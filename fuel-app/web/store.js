/*
 * Data layer. Two back ends with the same API:
 *   - LocalStore (default): one driver per phone; claims in localStorage, photos in IndexedDB.
 *   - FirebaseStore: Firebase Auth + Cloud Firestore (receipt photos are stored in Firestore,
 *     so the free Spark plan is enough; no Cloud Storage bucket is needed).
 *
 * Claim status flow: draft → submitted → verified → approved → paid
 *                    (returned = sent back to the driver to fix, rejected = closed)
 */
(function () {
  "use strict";

  var ROLES = ["driver", "verifier", "approver", "admin"];
  var ROLE_LABELS = { driver: "Driver / Staff", supervisor: "Supervisor", manager: "Manager", admin: "Admin", verifier: "Verifier", approver: "Approver" };
  var STATUS = {
    draft: { label: "Draft", tone: "muted" },
    submitted: { label: "Submitted", tone: "info" },
    verified: { label: "Verified", tone: "info" },
    approved: { label: "Approved", tone: "good" },
    paid: { label: "Paid", tone: "good" },
    returned: { label: "Returned", tone: "warn" },
    rejected: { label: "Rejected", tone: "bad" }
  };

  // Which roles may take which action, and the status it leads to.
  var ACTIONS = {
    submit: { to: "submitted", from: ["draft", "returned"], roles: ["owner"] },
    verify: { to: "verified", from: ["submitted"], roles: ["verifier", "admin"] },
    approve: { to: "approved", from: ["verified"], roles: ["approver", "admin"] },
    pay: { to: "paid", from: ["approved"], roles: ["approver", "admin"] },
    "return": { to: "returned", from: ["submitted", "verified"], roles: ["verifier", "approver", "admin"] },
    reject: { to: "rejected", from: ["submitted", "verified"], roles: ["verifier", "approver", "admin"] }
  };

  function can(profile, action, claim) {
    var a = ACTIONS[action];
    if (!a || !profile || !claim) return false;
    if (a.from.indexOf(claim.status) < 0) return false;
    if (a.roles.indexOf("owner") >= 0) return claim.ownerUid === profile.uid;
    return a.roles.indexOf(profile.role) >= 0;
  }

  function isStaff(p) {
    return !!p && p.role !== "driver";
  }

  function now() {
    return Date.now();
  }

  /** Today's date on this phone (Kuwait time), not UTC. */
  function localDay() {
    var d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function totals(receipts) {
    var t = { count: 0, litres: 0, amount: 0 };
    (receipts || []).forEach(function (r) {
      t.count++;
      t.litres += Number(r.litres) || 0;
      t.amount += Number(r.amount) || 0;
    });
    t.litres = Math.round(t.litres * 100) / 100;
    t.amount = Math.round(t.amount * 1000) / 1000;
    return t;
  }

  function applyAction(claim, action, actor, data) {
    var a = ACTIONS[action];
    var c = JSON.parse(JSON.stringify(claim));
    data = data || {};
    c.status = a.to;
    c.updatedAt = now();
    c.history = c.history || [];
    c.history.push({ status: a.to, action: action, byUid: actor.uid, byName: actor.name, at: now(), note: data.note || "" });
    if (action === "submit") {
      c.submittedAt = now();
      c.submissionDate = c.submissionDate || localDay();
    } else if (action === "verify") {
      c.verifiedBy = actor.name;
      c.verifiedByUid = actor.uid;
      c.verifiedAt = now();
    } else if (action === "approve") {
      c.approvedBy = actor.name;
      c.approvedByUid = actor.uid;
      c.approvedAt = now();
      c.amountApproved = Number(data.amountApproved);
      c.approverSignature = data.signature || "";
    } else if (action === "pay") {
      c.paidAt = now();
      c.paidRef = data.reference || "";
    }
    if (data.note) c.remarks = data.note;
    return c;
  }

  // ------------------------------------------------------------------ small IndexedDB helper (photos on the phone)

  function idb() {
    return new Promise(function (res, rej) {
      var r = indexedDB.open("ezfuel-photos", 1);
      r.onupgradeneeded = function () {
        r.result.createObjectStore("photos");
      };
      r.onsuccess = function () {
        res(r.result);
      };
      r.onerror = function () {
        rej(r.error);
      };
    });
  }

  function idbGet(key) {
    return idb().then(function (d) {
      return new Promise(function (res) {
        var q = d.transaction("photos").objectStore("photos").get(key);
        q.onsuccess = function () {
          res(q.result || null);
        };
        q.onerror = function () {
          res(null);
        };
      });
    });
  }

  function idbDel(key) {
    return idb().then(function (d) {
      d.transaction("photos", "readwrite").objectStore("photos").delete(key);
    }).catch(function () {});
  }

  function idbPut(key, val) {
    return idb().then(function (d) {
      return new Promise(function (res, rej) {
        var tx = d.transaction("photos", "readwrite");
        tx.objectStore("photos").put(val, key);
        tx.oncomplete = function () {
          res();
        };
        tx.onerror = function () {
          rej(tx.error);
        };
      });
    });
  }

  // ------------------------------------------------------------------ On-phone store (one driver per phone)

  function LocalStore() {
    var PROFILE = "ezfuel-profile", CLAIMS = "ezfuel-claims", COUNTER = "ezfuel-counter", BILLS = "ezfuel-bills";
    var profile = read(PROFILE, null);
    var claims = read(CLAIMS, []);
    var bills = read(BILLS, null);
    var authCbs = [], claimCbs = [], billCbs = [];
    if (bills === null) migrate();

    /** Version 1.x kept receipts inside claims. Turn them into bills: drafts become unclaimed bills. */
    function migrate() {
      bills = [];
      claims.forEach(function (c) {
        var claimed = c.status !== "draft";
        c.billIds = [];
        (c.receipts || []).forEach(function (r) {
          var b = { id: r.id || "b" + now() + Math.random().toString(36).slice(2, 6), date: r.date, station: r.station,
            odometer: r.odometer, litres: r.litres, amount: r.amount, photoId: r.photoId || "",
            claimId: claimed ? c.id : null, createdAt: c.createdAt || now() };
          r.id = b.id;
          bills.push(b);
          if (claimed) c.billIds.push(b.id);
        });
      });
      claims = claims.filter(function (c) { return c.status !== "draft"; });
      try {
        write(BILLS, bills);
        write(CLAIMS, claims);
      } catch (e) {}
    }

    function emitBills() {
      var list = bills.slice();
      billCbs.forEach(function (cb) { cb(list); });
    }

    function read(k, def) {
      try {
        var v = JSON.parse(localStorage.getItem(k));
        return v === null || v === undefined ? def : v;
      } catch (e) {
        return def;
      }
    }

    function write(k, v) {
      try {
        localStorage.setItem(k, JSON.stringify(v));
      } catch (e) {
        throw new Error("The phone's storage is full. Delete old claims or free some space.");
      }
    }

    function emit() {
      var list = claims.slice().sort(function (x, y) { return (y.updatedAt || 0) - (x.updatedAt || 0); });
      claimCbs.forEach(function (cb) { cb(list); });
    }

    function tellAuth() {
      authCbs.forEach(function (cb) { cb(profile); });
    }

    return {
      mode: "local",
      ROLES: ROLES,
      init: function () {
        return Promise.resolve();
      },
      onAuth: function (cb) {
        authCbs.push(cb);
        setTimeout(function () { cb(profile); }, 0);
      },
      createProfile: function (f) {
        profile = { uid: "me", name: f.name, employeeId: f.employeeId, department: f.department, vehicle: f.vehicle, role: "driver", active: true };
        write(PROFILE, profile);
        tellAuth();
        return Promise.resolve(profile);
      },
      updateProfile: function (f) {
        ["name", "employeeId", "department", "vehicle", "signature", "lang", "notifSeen", "deleteRequested", "phone", "civilId", "nationality", "emergencyName", "emergencyPhone", "photo", "mustChangePw", "myCar", "stamp", "officeEmail"].forEach(function (k) { if (k in f) profile[k] = f[k]; });
        write(PROFILE, profile);
        tellAuth();
        return Promise.resolve(profile);
      },
      signOut: function () {
        return Promise.resolve();
      },
      watchClaims: function (scope, cb) {
        if (scope !== "mine") return function () {};
        claimCbs.push(cb);
        setTimeout(emit, 0);
        return function () {
          claimCbs = claimCbs.filter(function (x) { return x !== cb; });
        };
      },
      newClaimNo: function () {
        var year = new Date().getFullYear(), c = read(COUNTER, { year: year, next: 1 });
        if (c.year !== year) c = { year: year, next: 1 };
        var n = c.next;
        write(COUNTER, { year: year, next: n + 1 });
        var emp = String(profile.employeeId || "").replace(/[^A-Za-z0-9-]/g, "").toUpperCase();
        return Promise.resolve("FUEL-" + (emp ? emp + "-" : "") + year + "-" + ("00" + n).slice(-3));
      },
      saveClaim: function (claim) {
        claim.updatedAt = now();
        if (!claim.id) {
          claim.id = "c" + now();
          claim.createdAt = now();
        }
        claim.totals = totals(claim.receipts);
        var copy = JSON.parse(JSON.stringify(claim));
        var i = claims.map(function (c) { return c.id; }).indexOf(claim.id);
        if (i >= 0) claims[i] = copy;
        else claims.push(copy);
        try {
          write(CLAIMS, claims);
        } catch (e) {
          return Promise.reject(e);
        }
        emit();
        return Promise.resolve(copy);
      },
      /** Deleting a claim puts its bills back in the list, ready for a new claim. */
      deleteClaim: function (id) {
        claims = claims.filter(function (c) { return c.id !== id; });
        bills.forEach(function (b) { if (b.claimId === id) b.claimId = null; });
        write(CLAIMS, claims);
        write(BILLS, bills);
        emit();
        emitBills();
        return Promise.resolve();
      },

      // ---- fuel bills ----
      watchBills: function (cb) {
        billCbs.push(cb);
        setTimeout(function () { cb(bills.slice()); }, 0);
        return function () {
          billCbs = billCbs.filter(function (x) { return x !== cb; });
        };
      },
      saveBill: function (bill) {
        var b = JSON.parse(JSON.stringify(bill));
        if (!b.id) {
          b.id = "b" + now() + Math.random().toString(36).slice(2, 6);
          b.createdAt = now();
          b.claimId = null;
        }
        b.updatedAt = now();
        var i = bills.map(function (x) { return x.id; }).indexOf(b.id);
        if (i >= 0) bills[i] = b;
        else bills.push(b);
        try {
          write(BILLS, bills);
        } catch (e) {
          return Promise.reject(e);
        }
        emitBills();
        return Promise.resolve(b);
      },
      deleteBill: function (id) {
        var b = bills.filter(function (x) { return x.id === id; })[0];
        if (!b) return Promise.resolve();
        if (b.claimId) return Promise.reject(new Error("This bill is part of a claim. Delete the claim first."));
        bills = bills.filter(function (x) { return x.id !== id; });
        write(BILLS, bills);
        emitBills();
        if (b.photoId) idbDel(b.photoId);
        return Promise.resolve();
      },
      /** Makes a submitted claim from the given bills (oldest first) and marks them as claimed. */
      createClaim: function (billIds, extra) {
        var self = this;
        var chosen = bills.filter(function (b) { return billIds.indexOf(b.id) >= 0 && !b.claimId; })
          .sort(function (a, b) { return (a.date || "").localeCompare(b.date || "") || (Number(a.odometer) || 0) - (Number(b.odometer) || 0); });
        if (!chosen.length) return Promise.reject(new Error("No bills to claim."));
        return self.newClaimNo().then(function (no) {
          var t = now();
          var c = {
            claimNo: no, ownerUid: "me", driverName: profile.name, employeeId: profile.employeeId, department: profile.department,
            vehicle: profile.vehicle, periodFrom: chosen[0].date, periodTo: chosen[chosen.length - 1].date,
            submissionDate: new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10),
            receipts: chosen.map(function (b) {
              return { id: b.id, date: b.date, station: b.station, odometer: b.odometer, litres: b.litres, amount: b.amount, photoId: b.photoId };
            }),
            billIds: chosen.map(function (b) { return b.id; }), declaration: true, driverSignature: (extra && extra.signature) || "",
            mileage: (extra && extra.mileage) || null, byVeh: (extra && extra.byVeh) || null,
            status: "submitted", submittedAt: t, history: [{ status: "submitted", action: "submit", byUid: "me", byName: profile.name, at: t, note: "" }]
          };
          return self.saveClaim(c);
        }).then(function (saved) {
          bills.forEach(function (b) { if (saved.billIds.indexOf(b.id) >= 0) b.claimId = saved.id; });
          write(BILLS, bills);
          emitBills();
          return saved;
        });
      },
      /** On the phone the driver moves their own claim: finish (submit), mark paid, or reopen. */
      act: function (claim, action, data) {
        var c = JSON.parse(JSON.stringify(claim));
        data = data || {};
        c.history = c.history || [];
        if (action === "submit") {
          c.status = "submitted";
          c.submittedAt = now();
          c.submissionDate = c.submissionDate || localDay();
        } else if (action === "markPaid") {
          c.status = "paid";
          c.paidAt = data.paidAt || now();
          c.paidAmount = Number(data.amount);
          c.paidRef = data.reference || "";
        } else if (action === "reopen") {
          c.status = "submitted";
          delete c.paidAt;
          delete c.paidAmount;
          delete c.paidRef;
        } else {
          return Promise.reject(new Error("Unknown action"));
        }
        c.history.push({ status: c.status, action: action, byUid: "me", byName: profile.name, at: now(), note: data.note || "" });
        return this.saveClaim(c);
      },
      savePhoto: function (claimId, dataUrl) {
        var id = "p" + now() + Math.random().toString(36).slice(2, 6);
        return idbPut(id, dataUrl).then(function () { return id; }).catch(function () {
          throw new Error("Couldn't store the photo. The phone may be out of space.");
        });
      },
      getPhoto: function (claimId, photoId) {
        return photoId ? idbGet(photoId) : Promise.resolve(null);
      }
    };
  }

  // ------------------------------------------------------------------ Firebase store

  /**
   * Online store (Firebase Auth + Cloud Firestore). Drivers keep their own bills and claims;
   * the office (role "admin") sees everyone's. Photos are stored in Firestore so the free plan is enough.
   *   users/{uid}    profile, role (driver | admin), signature
   *   bills/{id}     ownerUid, date, station, odometer, litres, amount, photoId, claimId
   *   claims/{id}    ownerUid, claimNo, receipts, billIds, mileage, status (submitted | paid)
   *   photos/{id}    ownerUid, data (JPEG data URL)
   *   counters/{uid} next claim number for that driver
   */
  function FirebaseStore(cfg) {
    var auth, db;
    var current = null;
    var authCbs = [];

    function friendly(e) {
      var m = {
        "auth/invalid-credential": "Wrong email or password.",
        "auth/invalid-login-credentials": "Wrong email or password.",
        "auth/wrong-password": "Wrong email or password.",
        "auth/user-not-found": "No account with that email. Create one first.",
        "auth/email-already-in-use": "An account with this email already exists. Sign in instead.",
        "auth/weak-password": "Use a password with at least 6 characters.",
        "auth/invalid-email": "That email address doesn't look right.",
        "auth/network-request-failed": "No internet connection. Try again when you're online.",
        "auth/too-many-requests": "Too many tries. Wait a minute and try again.",
        "permission-denied": "You don't have permission to do that."
      };
      return new Error(m[e && e.code] || (e && e.message) || "Something went wrong.");
    }

    function clean(o) {
      return JSON.parse(JSON.stringify(o));
    }

    function clockError(e) {
      if (e && e.code === "permission-denied") {
        return new Error("Couldn't save the time. Check that your phone's date and time are set to automatic, then try again.");
      }
      return friendly(e);
    }

    function list(snap) {
      return snap.docs.map(function (d) {
        var x = d.data();
        x.id = d.id;
        return x;
      });
    }

    function profileOf(user) {
      return db.collection("users").doc(user.uid).get().then(function (snap) {
        if (snap.exists) {
          var p = snap.data();
          p.uid = user.uid;
          // the sign-in email was changed (Profile → Sign-in email): keep the users doc in step
          if (user.email && p.email !== user.email) {
            p.email = user.email;
            db.collection("users").doc(user.uid).update({ email: user.email }).catch(function () {});
          }
          return p;
        }
        // 8.10 a customer's login (claim "cust", set only by the server) never gets a staff account
        return user.getIdTokenResult().then(function (t) {
          return t.claims && t.claims.cust === true ? { uid: user.uid, email: user.email || "", name: user.displayName || "", cust: true, active: true } : newProfile(user);
        });
      });
    }
    function newProfile(user) {
        var f = JSON.parse(sessionStorage.getItem("ezfuel-signup") || "{}");
        var p2 = {
          name: f.name || user.email.split("@")[0], email: user.email, employeeId: f.employeeId || "",
          department: f.department || "", vehicle: f.vehicle || "", lang: f.lang === "ar" ? "ar" : "en", role: "driver", active: false, pending: true, fuel: false, createdAt: now()
        };
        if (f.phone) p2.phone = f.phone;
        if (f.mgmt) p2.mgmt = true; // signed up as management / CEO (photo and number later); EZ Management decides the role
        var photo = sessionStorage.getItem("ezfuel-signup-photo") || "", full = sessionStorage.getItem("ezfuel-signup-photo-full") || "";
        if (photo.indexOf("data:image/") === 0 && photo.length < 80000) p2.photo = photo; else photo = "";
        return db.collection("users").doc(user.uid).set(p2).then(function () {
          sessionStorage.removeItem("ezfuel-signup");
          sessionStorage.removeItem("ezfuel-signup-photo");
          sessionStorage.removeItem("ezfuel-signup-photo-full");
          if (full.indexOf("data:image/") === 0 && full.length < 900000) db.collection("photos").doc(user.uid).set({ data: full, at: now() }).catch(function () {});
          store.ping(["_admin", "_managers"], { title: "New account waiting: " + p2.name, body: p2.email, href: "#/home" }, { uid: user.uid, name: p2.name });
          p2.uid = user.uid;
          return p2;
        });
    }

    function tellAuth() {
      authCbs.forEach(function (cb) { cb(current); });
    }

    var store = {
      mode: "firebase",
      ROLES: ["driver", "supervisor", "manager", "admin"],
      init: function () {
        firebase.initializeApp(cfg);
        auth = firebase.auth();
        db = firebase.firestore();
        if ((window.EZ_CONFIG || {}).useEmulators) {
          // local test database (developers only)
          auth.useEmulator("http://localhost:9099", { disableWarnings: true });
          db.useEmulator("localhost", 8080);
        }
        try {
          // keeps working without signal; changes upload when back online
          db.enablePersistence({ synchronizeTabs: true }).catch(function () {});
        } catch (e) {}
        return Promise.resolve();
      },
      onAuth: function (cb) {
        authCbs.push(cb);
        auth.onAuthStateChanged(function (user) {
          if (!user) {
            current = null;
            cb(null);
            return;
          }
          profileOf(user).then(function (p) {
            current = p;
            cb(p);
            // follow changes to the account (e.g. the admin allows it) while the app is open
            if (store.unwatchMe) store.unwatchMe();
            store.unwatchMe = db.collection("users").doc(user.uid).onSnapshot(function (s) {
              if (!s.exists || !current || current.uid !== user.uid) return;
              var x = s.data();
              x.uid = user.uid;
              if (x.active !== current.active || x.role !== current.role || x.pending !== current.pending || x.fuel !== current.fuel || x.track !== current.track || x.wh !== current.wh || x.sales !== current.sales || x.upd !== current.upd || x.ceo !== current.ceo || x.hr !== current.hr || x.leaveDays !== current.leaveDays || (x.homeWh || "") !== (current.homeWh || "")) {
                current = x;
                cb(x);
              } else {
                current = x;
              }
            }, function () {});
          }).catch(function () {
            current = null;
            cb(null);
          });
        });
      },
      signIn: function (email, pw) {
        return auth.signInWithEmailAndPassword(email, pw).catch(function (e) { throw friendly(e); });
      },
      signUp: function (f, photo, full) {
        var keep = {};
        ["name", "department", "vehicle", "lang", "phone", "mgmt"].forEach(function (k) { if (f[k]) keep[k] = f[k]; }); // never the password
        sessionStorage.setItem("ezfuel-signup", JSON.stringify(keep));
        try { if (photo) sessionStorage.setItem("ezfuel-signup-photo", photo); } catch (e) {}
        try { if (full) sessionStorage.setItem("ezfuel-signup-photo-full", full); } catch (e) {}
        return auth.createUserWithEmailAndPassword(f.email, f.password).catch(function (e) { throw friendly(e); });
      },
      resetPassword: function (email) {
        return auth.sendPasswordResetEmail(email).catch(function (e) { throw friendly(e); });
      },
      /** Your own new password (just after signing in, e.g. after the admin set a temporary one). */
      changePassword: function (pw) {
        var u = auth.currentUser;
        if (!u) return Promise.reject(new Error("Please sign in again."));
        return u.updatePassword(pw).catch(function (e) {
          if (e && e.code === "auth/requires-recent-login") throw new Error("For safety, sign out and sign in again, then change your password.");
          throw friendly(e);
        });
      },
      /** Your own new sign-in email: checks your password, then Firebase emails a link to the new address;
       *  the email changes only when that link is opened (then sign in again with the new email). */
      changeEmail: function (email, pw) {
        var u = auth.currentUser;
        if (!u) return Promise.reject(new Error("Please sign in again."));
        var cred = firebase.auth.EmailAuthProvider.credential(u.email, pw);
        return u.reauthenticateWithCredential(cred).then(function () {
          return u.verifyBeforeUpdateEmail(email);
        }).catch(function (e) {
          if (e && e.code === "auth/requires-recent-login") throw new Error("For safety, sign out and sign in again, then try again.");
          if (e && e.code === "auth/email-already-in-use") throw new Error("Another account already uses this email. Ask for that account to be deleted first, or use a different email.");
          throw friendly(e);
        });
      },
      /** 7.16.23 EZ Management: delete a person's whole account – sign-in email too (server function deleteUserAccount). err.noServer = not deployed yet. */
      deleteAccount: function (uid) {
        var u = auth.currentUser;
        if (!u) return Promise.reject(new Error("Please sign in again."));
        var url = cfg.useEmulators || (window.EZ_CONFIG || {}).useEmulators ? "http://127.0.0.1:5001/" + cfg.projectId + "/us-central1/deleteUserAccount"
          : "https://us-central1-" + cfg.projectId + ".cloudfunctions.net/deleteUserAccount";
        var noServer = function () { var e = new Error("The server is not updated yet: run the server update on the PC (firebase deploy --only functions)."); e.noServer = true; return e; };
        return u.getIdToken().then(function (tok) {
          return fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok }, body: JSON.stringify({ data: { uid: uid } }) });
        }).then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (j) {
            if (r.ok && j.result) return j.result;
            if (r.status === 404) throw noServer();
            throw new Error((j.error && j.error.message) || "Couldn't delete the account.");
          });
        }, function () { throw noServer(); });
      },
      /** 8.7 call a server function (callable protocol) with the person's ID token; err.noServer when it isn't deployed */
      callFn: function (name, data) {
        var u = auth.currentUser;
        if (!u) return Promise.reject(new Error("Please sign in again."));
        var url = cfg.useEmulators || (window.EZ_CONFIG || {}).useEmulators ? "http://127.0.0.1:5001/" + cfg.projectId + "/us-central1/" + name
          : "https://us-central1-" + cfg.projectId + ".cloudfunctions.net/" + name;
        return u.getIdToken().then(function (tok) {
          return fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok }, body: JSON.stringify({ data: data || {} }) });
        }).then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (j) {
            if (r.ok && j.result) return j.result;
            if (r.status === 404) throw Object.assign(new Error("The email server is not set up yet – EZ Management deploys the server functions once."), { noServer: true });
            throw new Error((j.error && j.error.message) || ("Server error " + r.status));
          });
        }, function () { throw new Error("No connection to the server – check the internet and try again."); });
      },
      /** Admins: a new password for someone, without email (server function setUserPassword; needs the server deployed). */
      setUserPassword: function (uid, pw) {
        var u = auth.currentUser;
        if (!u) return Promise.reject(new Error("Please sign in again."));
        var url = cfg.useEmulators || (window.EZ_CONFIG || {}).useEmulators ? "http://127.0.0.1:5001/" + cfg.projectId + "/us-central1/setUserPassword"
          : "https://us-central1-" + cfg.projectId + ".cloudfunctions.net/setUserPassword";
        return u.getIdToken().then(function (tok) {
          return fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok }, body: JSON.stringify({ data: { uid: uid, password: pw } }) });
        }).then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (j) {
            if (r.ok && j.result) return j.result;
            if (r.status === 404) throw new Error("The password server is not set up yet (Step B). Use \"Send reset email\" for now.");
            throw new Error((j.error && j.error.message) || "Couldn't set the password.");
          });
        }, function () { throw new Error("The password server is not set up yet (Step B), or there is no connection. Use \"Send reset email\" for now."); });
      },
      signOut: function () {
        try { if (window.EZAndroid && window.EZAndroid.stopTracking) window.EZAndroid.stopTracking(); } catch (e) {}
        try { if (window.EZAndroid && window.EZAndroid.stopNotify) window.EZAndroid.stopNotify(); } catch (e) {}
        if (store.unwatchMe) store.unwatchMe();
        store.unwatchMe = null;
        return auth.signOut();
      },
      updateProfile: function (f) {
        var allowed = {};
        ["name", "department", "vehicle", "signature", "lang", "notifSeen", "deleteRequested", "phone", "civilId", "nationality", "emergencyName", "emergencyPhone", "photo", "mustChangePw", "myCar", "stamp", "officeEmail"].forEach(function (k) { if (k in f) allowed[k] = f[k]; });
        return db.collection("users").doc(current.uid).update(allowed).then(function () {
          for (var k in allowed) current[k] = allowed[k];
          if ("photo" in allowed || "phone" in allowed || "name" in allowed) store.syncAvatar();
          tellAuth();
          return current;
        }).catch(function (e) { throw friendly(e); });
      },

      // ---- live lists ----
      watchClaims: function (scope, cb) {
        var q = scope === "all" ? db.collection("claims") : db.collection("claims").where("ownerUid", "==", current.uid);
        return q.onSnapshot(function (snap) {
          cb(list(snap).sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); }));
        }, function (e) { cb([], friendly(e)); });
      },
      watchBills: function (cb, scope) {
        var q = scope === "all" ? db.collection("bills") : db.collection("bills").where("ownerUid", "==", current.uid);
        return q.onSnapshot(function (snap) { cb(list(snap)); }, function (e) { cb([], friendly(e)); });
      },
      watchUsers: function (cb) {
        return db.collection("users").onSnapshot(function (snap) {
          cb(snap.docs.map(function (d) { var u = d.data(); u.uid = d.id; return u; }));
        }, function () { cb([]); });
      },
      /** Instant notifications: this browser's push token, kept in pushtokens/{uid} for the server function. */
      savePushToken: function (token) {
        if (!current || !token) return Promise.resolve();
        return db.collection("pushtokens").doc(current.uid).set({ tokens: firebase.firestore.FieldValue.arrayUnion(token), at: now() }, { merge: true });
      },
      /** EZ Management (owner/main {uid, name}): the one admin who changes people's access and settings. */
      watchOwner: function (cb) {
        // not allowed to read = someone else is EZ Management (their name stays hidden); 8.6.2: look again every minute, so a person
        // just made a second EZ Management account gets EZ Management options without reopening the app
        var off = null, timer = null, stopped = false;
        function go() {
          off = db.collection("owner").doc("main").onSnapshot(function (d) { cb(d.exists ? d.data() : null); }, function () {
            cb({ hidden: true });
            if (!stopped) timer = setTimeout(go, 60000);
          });
        }
        go();
        return function () { stopped = true; clearTimeout(timer); if (off) off(); };
      },
      /** appupdate/main {mode: latest | pin | off, version}: which online update the Android phones may take. */
      watchAppUpdate: function (cb) {
        return db.collection("appupdate").doc("main").onSnapshot(function (d) { cb(d.exists ? d.data() : { mode: "latest", none: true }); }, function () { cb({ mode: "latest", none: true }); }); // auto update unless EZ Management chose otherwise
      },
      setAppUpdate: function (data) {
        data.at = now(); data.by = current.name || "";
        return db.collection("appupdate").doc("main").set(data).catch(function (e) { throw friendly(e); });
      },
      /** 8.6.2 the main EZ Management account sets the second EZ Management accounts (owner/main.co). */
      setCoOwners: function (co, names) {
        return db.collection("owner").doc("main").update({ co: co, coNames: names || {}, coAt: now() }).catch(function (e) { throw friendly(e); });
      },
      claimOwner: function () {
        return db.collection("owner").doc("main").set({ uid: current.uid, name: current.name || "", at: now() }).catch(function (e) { throw friendly(e); });
      },
      setUser: function (uid, fields) {
        return db.collection("users").doc(uid).update(fields).catch(function (e) { throw friendly(e); });
      },
      /** 7.9 EZ Management edits a staff member's details; their team-contact / photo copies are kept in step. */
      editStaff: function (uid, fields, full, mgmt) {
        fields = clean(fields);
        // office notes live apart (the person can read their own users doc): staffnotes/{uid}, office only
        var notes = fields.staffNotes; delete fields.staffNotes;
        var pn = notes === undefined ? Promise.resolve() : db.collection("staffnotes").doc(uid).set({ text: notes || "", by: current.name || "", at: now() });
        return pn.then(function () { return db.collection("users").doc(uid).update(fields); }).then(function () {
          var a = { name: fields.name || "", phone: fields.phone || "", at: now() };
          if (typeof fields.photo === "string" && fields.photo.length < 80000) a.photo = fields.photo;
          return Promise.all([
            db.collection("contacts").doc(uid).set({ name: mgmt ? "" : a.name, phone: mgmt ? "" : a.phone, at: a.at }).catch(function () {}),
            db.collection("avatars").doc(uid).set(mgmt ? Object.assign({}, a, { phone: "" }) : a, { merge: true }).catch(function () {}),
            full ? db.collection("photos").doc(uid).set({ data: full, at: now() }) : null
          ]);
        }).catch(function (e) { throw friendly(e); });
      },
      /** Admin: removes a person's profile and salary (their sign-in then has no access). Work records stay. */
      deleteUser: function (uid) {
        return db.collection("pay").doc(uid).delete().catch(function () {}).then(function () {
          return db.collection("users").doc(uid).delete();
        }).catch(function (e) { throw friendly(e); });
      },

      // ---- bills ----
      saveBill: function (bill) {
        var b = clean(bill);
        var ref = b.id ? db.collection("bills").doc(b.id) : db.collection("bills").doc();
        if (!b.id) {
          b.createdAt = now();
          b.claimId = null;
          b.ownerUid = current.uid;
        }
        b.driverName = current.name;
        b.updatedAt = now();
        delete b.id;
        return ref.set(b).then(function () { b.id = ref.id; return b; }).catch(function (e) { throw friendly(e); });
      },
      deleteBill: function (id) {
        var ref = db.collection("bills").doc(id);
        return ref.get().then(function (s) {
          if (!s.exists) return;
          if (s.data().claimId) throw new Error("This bill is part of a claim. Delete the claim first.");
          var pid = s.data().photoId;
          return ref.delete().then(function () {
            if (pid) db.collection("photos").doc(pid).delete().catch(function () {});
          });
        }).catch(function (e) { throw e.code ? friendly(e) : e; });
      },

      // ---- claims ----
      newClaimNo: function () {
        var ref = db.collection("counters").doc(current.uid), year = new Date().getFullYear();
        var emp = String(current.employeeId || "").replace(/[^A-Za-z0-9-]/g, "").toUpperCase();
        return db.runTransaction(function (tx) {
          return tx.get(ref).then(function (s) {
            var n = s.exists && s.data().year === year ? s.data().next : 1;
            tx.set(ref, { year: year, next: n + 1 });
            return n;
          });
        }).then(function (n) {
          return "FUEL-" + (emp ? emp + "-" : "") + year + "-" + ("00" + n).slice(-3);
        });
      },
      /** Creates the claim and marks its bills as claimed in one go. */
      createClaim: function (billIds, extra, bills) {
        var chosen = bills.filter(function (b) { return billIds.indexOf(b.id) >= 0 && !b.claimId; })
          .sort(function (a, b) { return (a.date || "").localeCompare(b.date || "") || (Number(a.odometer) || 0) - (Number(b.odometer) || 0); });
        if (!chosen.length) return Promise.reject(new Error("No bills to claim."));
        return this.newClaimNo().then(function (no) {
          var t = now(), ref = db.collection("claims").doc();
          var c = {
            claimNo: no, ownerUid: current.uid, driverName: current.name, employeeId: current.employeeId || "", department: current.department || "",
            vehicle: (function () { var pl = chosen.map(function (b) { return b.vehiclePlate || ""; }).filter(function (x, i, arr) { return arr.indexOf(x) === i; });
              return pl.length === 1 && pl[0] ? pl[0] : (extra && extra.vehicle) || current.vehicle || ""; })(), periodFrom: chosen[0].date, periodTo: chosen[chosen.length - 1].date,
            submissionDate: new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10),
            receipts: chosen.map(function (b) { return { id: b.id, date: b.date, station: b.station, odometer: b.odometer, litres: b.litres, amount: b.amount, photoId: b.photoId || "",
              vehicleId: b.vehicleId || "", vehiclePlate: b.vehiclePlate || "", fuelType: b.fuelType || "" }; }),
            billIds: chosen.map(function (b) { return b.id; }), declaration: true, driverSignature: (extra && extra.signature) || "",
            mileage: (extra && extra.mileage) || null, byVeh: (extra && extra.byVeh) || null, ownVehicle: current.vehicle || "",
            status: "submitted", submittedAt: t, createdAt: t, updatedAt: t,
            history: [{ status: "submitted", action: "submit", byUid: current.uid, byName: current.name, at: t, note: "" }]
          };
          c.totals = totals(c.receipts);
          var batch = db.batch();
          batch.set(ref, clean(c));
          chosen.forEach(function (b) { batch.update(db.collection("bills").doc(b.id), { claimId: ref.id, updatedAt: t }); });
          return batch.commit().then(function () {
            c.id = ref.id;
            store.ping(["_office"], { title: "Fuel claim to verify: " + c.driverName, body: no + " · KD " + (c.totals && c.totals.amount != null ? Number(c.totals.amount).toFixed(3) : ""), href: "#/claim/" + c.id });
            return c;
          });
        }).catch(function (e) { throw e.code ? friendly(e) : e; });
      },
      /** Deleting a claim puts its bills back. */
      deleteClaim: function (id) {
        var ref = db.collection("claims").doc(id);
        return ref.get().then(function (s) {
          if (!s.exists) return;
          var batch = db.batch();
          (s.data().billIds || []).forEach(function (bid) { batch.update(db.collection("bills").doc(bid), { claimId: null, updatedAt: now() }); });
          batch.delete(ref);
          return batch.commit();
        }).catch(function (e) { throw friendly(e); });
      },
      /** 8.9.99: the driver signs that they received the money for a paid claim (rules: own claim, once, only these fields). */
      receiveClaim: function (claim, sig) {
        var at = now(), h = (claim.history || []).concat([{ status: "paid", action: "received", byUid: current.uid, byName: current.name, at: at, note: "Payment received (signed)" }]);
        return db.collection("claims").doc(claim.id).update({ receivedAt: at, receivedSig: sig, receivedName: current.name, updatedAt: at, history: h }).then(function () {
          var to = claim.paidByUid ? [claim.paidByUid] : ["_managers"];
          store.ping(to, { title: current.name + " confirmed receiving " + (Math.round((claim.paidAmount != null ? claim.paidAmount : claim.amountApproved || 0) * 1000) / 1000).toFixed(3) + " KD", body: "Fuel claim " + (claim.claimNo || ""), href: "#/claim/" + claim.id });
        }).catch(function (e) { throw friendly(e); });
      },
      act: function (claim, action, data) {
        var c = clean(claim), id = c.id;
        data = data || {};
        if (action === "verify") {
          // a supervisor (or manager) has checked the bills: fills "Verified by" on the form
          c.status = "verified";
          c.verifiedBy = current.name;
          c.verifiedByUid = current.uid;
          c.verifiedAt = now();
          if (data.note) c.remarks = data.note;
        } else if (action === "approve") {
          // the manager approves; if nobody verified it first, the manager counts as the verifier too
          c.status = "approved";
          if (!c.verifiedAt) {
            c.verifiedBy = current.name;
            c.verifiedByUid = current.uid;
            c.verifiedAt = now();
          }
          c.approvedBy = current.name;
          c.approvedByUid = current.uid;
          c.approvedAt = now();
          c.amountApproved = Number(data.amountApproved);
          c.approverSignature = data.signature || "";
          c.remarks = data.note || "";
        } else if (action === "return" || action === "reject") {
          c.status = action === "return" ? "returned" : "rejected";
          c.remarks = data.note || "";
        } else if (action === "markPaid") {
          c.status = "paid";
          c.paidAt = data.paidAt || now();
          c.paidAmount = Number(data.amount);
          c.paidRef = data.reference || "";
          c.paidBy = current.name;
          c.paidByUid = current.uid;
          c.paidMethod = data.method || "";
        } else if (action === "reopen") {
          c.status = c.approvedAt ? "approved" : "submitted";
          ["paidAt", "paidAmount", "paidRef", "paidBy", "paidByUid", "paidMethod", "receivedAt", "receivedSig", "receivedName"].forEach(function (k) { delete c[k]; });
        } else {
          return Promise.reject(new Error("Unknown action"));
        }
        c.updatedAt = now();
        c.history = c.history || [];
        c.history.push({ status: c.status, action: action, byUid: current.uid, byName: current.name, at: now(), note: data.note || "" });
        delete c.id;
        return db.collection("claims").doc(id).set(c).then(function () {
          c.id = id;
          var word = { verify: "verified", approve: "approved", "return": "returned to you", reject: "rejected", markPaid: "paid" }[action];
          if (word) store.ping([c.ownerUid], { title: "Fuel claim " + (c.claimNo || "") + " " + word, body: (data.note ? data.note : "") , href: "#/claim/" + id });
          if (action === "verify") store.ping(["_managers"], { title: "Fuel claim to approve: " + (c.driverName || ""), body: (c.claimNo || "") + " · verified by " + current.name, href: "#/claim/" + id });
          return c;
        }).catch(function (e) { throw friendly(e); });
      },

      // ---- 8.2 fuel prices (KD per litre) for petrol / super petrol / diesel / super diesel: settings/fuel, admins write ----
      watchFuelPrices: function (cb) {
        return db.collection("settings").doc("fuel").onSnapshot(function (snap) { cb(snap.exists ? snap.data() : {}); }, function () { cb({}); });
      },
      saveFuelPrices: function (p) {
        return db.collection("settings").doc("fuel").set(clean(Object.assign({}, p, { at: now(), by: current.name || "", byUid: current.uid }))).catch(function (e) { throw friendly(e); });
      },
      /** A fuel bill on a company vehicle moves the vehicle's odometer forward (rules: only odometer / odoDate / odoBy, and only upwards). */
      bumpVehicleOdo: function (vid, km, date) {
        return db.collection("vehicles").doc(vid).update({ odometer: km, odoDate: date, odoBy: current.name || "" }).catch(function () {});
      },
      // ---- company settings (warehouses, shifts, overtime rules, holidays) ----
      watchSettings: function (cb) {
        return db.collection("settings").doc("company").onSnapshot(function (snap) {
          cb(snap.exists ? snap.data() : null);
        }, function () { cb(null); });
      },
      saveSettings: function (data) {
        return db.collection("settings").doc("company").set(clean(data)).catch(function (e) { throw friendly(e); });
      },

      // ---- salaries (admin and managers only) ----
      // ---- warehouse: customers and goods IN / OUT notes ----
      watchCustomers: function (cb) {
        return db.collection("customers").onSnapshot(function (snap) { cb(list(snap)); }, function () { cb([]); });
      },
      saveCustomer: function (id, data) {
        data = clean(data);
        data.updatedAt = now();
        if (id) return db.collection("customers").doc(id).update(data).then(function () { return id; }).catch(function (e) { throw friendly(e); });
        data.createdAt = now();
        data.createdByUid = current.uid;
        var ref = db.collection("customers").doc();
        return ref.set(data).then(function () { return ref.id; }).catch(function (e) { throw friendly(e); });
      },
      deleteCustomer: function (id) {
        return db.collection("customers").doc(id).delete().catch(function (e) { throw friendly(e); });
      },
      /** IN/OUT notes from a date (yyyy-mm-dd) onwards. */
      watchMoves: function (fromDate, cb) {
        return db.collection("whmoves").where("date", ">=", fromDate).onSnapshot(function (snap) { cb(list(snap)); }, function (e) { cb([], friendly(e)); });
      },
      /** Notes between two dates (yyyy-mm-dd, both included), read once: for monthly reports. */
      movesBetween: function (from, to) {
        return db.collection("whmoves").where("date", ">=", from).where("date", "<=", to).get().then(list).catch(function (e) { throw friendly(e); });
      },
      /** One customer's whole history. */
      customerMoves: function (customerId) {
        return db.collection("whmoves").where("customerId", "==", customerId).get().then(list).catch(function (e) { throw friendly(e); });
      },
      /** New note: numbered IN-2026-0001 / OUT-2026-0001 (needs a connection, so two people never get the same number). */
      createMove: function (data) {
        var year = String(data.date || "").slice(0, 4), cref = db.collection("whcounters").doc(data.type + "-" + year), ref = db.collection("whmoves").doc();
        return db.runTransaction(function (tx) {
          return tx.get(cref).then(function (c) {
            var n = (c.exists ? c.data().n : 0) + 1;
            tx.set(cref, { n: n });
            data = clean(data);
            data.no = (data.type === "in" ? "IN-" : "OUT-") + year + "-" + ("000" + n).slice(-4);
            data.createdAt = now();
            data.createdByUid = current.uid;
            data.createdBy = current.name || "";
            tx.set(ref, data);
            return { id: ref.id, no: data.no };
          });
        }).catch(function (e) {
          if (e && (e.code === "unavailable" || e.code === "failed-precondition")) throw new Error("No connection: a new IN/OUT note needs internet to get its number. Try again when online.");
          throw friendly(e);
        });
      },
      /** Warehouse photos (shrunk JPEG data URLs), readable by warehouse staff. */
      saveWhPhoto: function (dataUrl) {
        var ref = db.collection("whphotos").doc();
        return ref.set({ data: dataUrl, ownerUid: current.uid, createdAt: now() }).then(function () { return ref.id; })
          .catch(function (e) { throw friendly(e); });
      },
      getWhPhoto: function (id) {
        return db.collection("whphotos").doc(id).get().then(function (s) { return s.exists ? s.data().data : null; }).catch(function () { return null; });
      },
      deleteWhPhoto: function (id) {
        return db.collection("whphotos").doc(id).delete().catch(function () {});
      },
      updateMove: function (id, data) {
        data = clean(data);
        data.updatedAt = now();
        data.updatedBy = current.name || "";
        return db.collection("whmoves").doc(id).update(data).catch(function (e) { throw friendly(e); });
      },
      deleteMove: function (id) {
        return db.collection("whmoves").doc(id).delete().catch(function (e) { throw friendly(e); });
      },

      // ---- general helpers for the section files (vehicles.js ...) ----
      db: function () { return db; },
      me: function () { return current; },
      friendly: friendly,
      /** Next number like EXP-2026-0001, counted in collection/doc {n} inside a transaction (needs a connection). */
      nextNo: function (col, doc, prefix, year, ref, data) {
        var cref = db.collection(col).doc(doc);
        return db.runTransaction(function (tx) {
          return tx.get(cref).then(function (c) {
            var n = (c.exists ? c.data().n : 0) + 1;
            tx.set(cref, { n: n });
            data.no = prefix + "-" + year + "-" + ("000" + n).slice(-4);
            tx.set(ref, clean(data));
            return data.no;
          });
        }).catch(function (e) {
          if (e && (e.code === "unavailable" || e.code === "failed-precondition")) throw new Error("No connection: this needs internet to get its number. Try again when online.");
          throw friendly(e);
        });
      },
      clean: clean,

      /** Live positions of people on duty (office only). */
      watchLive: function (cb) {
        return db.collection("live").onSnapshot(function (snap) { cb(list(snap)); }, function () { cb([]); });
      },
      /** One person's route for one day: {points: [{t, lat, lng, acc}]} or null. */
      watchRoute: function (uid, date, cb) {
        return db.collection("route").doc(uid + "_" + date).onSnapshot(function (d) { cb(d.exists ? d.data() : null); }, function () { cb(null); });
      },
      /** LIVE on iPhone / PC (7.16.29): one location point while the app is open → live/{uid} and route/{uid}_{date}, like the Android app. */
      sendLive: function (l, date) {
        var u = auth.currentUser;
        if (!u || !current) return Promise.reject(new Error("Not signed in"));
        var b = db.batch(), pt = { t: l.t, lat: l.lat, lng: l.lng, acc: l.acc };
        b.set(db.collection("route").doc(u.uid + "_" + date), { ownerUid: u.uid, name: current.name || "", date: date, points: firebase.firestore.FieldValue.arrayUnion(pt) }, { merge: true });
        b.set(db.collection("live").doc(u.uid), { ownerUid: u.uid, name: current.name || "", date: date, t: l.t, lat: l.lat, lng: l.lng, acc: l.acc, dev: "web", at: firebase.firestore.FieldValue.serverTimestamp() });
        return b.commit();
      },
      /** 8.5: location switched off / blocked while clocked in (the next position clears it). Pings the managers once when off. */
      setLocOff: function (off, reason, dev) {
        var u = auth.currentUser;
        if (!u || !current) return Promise.resolve();
        var t = now();
        return db.collection("live").doc(u.uid).set({ ownerUid: u.uid, name: current.name || "", locOff: !!off, offReason: off ? String(reason || "") : "", offAt: off ? t : 0, dev: dev || "web" }, { merge: true });
      },
      /** What the Android app needs to send on-duty locations as this person. */
      trackingInfo: function () {
        var u = auth.currentUser;
        return u && current ? { apiKey: cfg.apiKey, projectId: cfg.projectId, uid: u.uid, name: current.name || "", refreshToken: u.refreshToken, intervalSec: 120 } : null;
      },
      // ---- phone pop-ups: ping/{uid} for one person, ping/_all|_staff|_office|_managers|_admin for groups ----
      /** The ping documents this person reads. */
      pingDocs: function (p) {
        p = p || current;
        if (!p || !p.uid) return [];
        var d = [p.uid, "_all"], r = p.role;
        if (p.active === false) return [p.uid];
        d.push(r === "driver" ? "_staff" : "_office");
        if (r === "manager" || r === "admin") d.push("_managers");
        if (r === "admin") d.push("_admin");
        return d;
      },
      /** Tells people (uids or groups) about something: {title, body, href}. Never fails the caller. */
      ping: function (to, item, by) {
        by = by || current;
        if (!by || !by.uid) return Promise.resolve();
        var t = now(), it = { at: t, byUid: by.uid, byName: String(by.name || "").slice(0, 80), title: String(item.title || "").slice(0, 150),
          body: String(item.body || "").slice(0, 300), href: String(item.href || "#/notif").slice(0, 100) };
        if (item.prio === "high") it.prio = "high"; // shown as an urgent pop-up (sound, on top of the screen)
        var seen = {};
        return Promise.all((to || []).filter(function (id) {
          if (!id || id === by.uid || seen[id]) return false;
          return (seen[id] = true);
        }).map(function (id) {
          return db.collection("ping").doc(id).set({ items: firebase.firestore.FieldValue.arrayUnion(it), at: t }, { merge: true }).catch(function () {});
        })).catch(function () {});
      },
      /** Calls cb(item) for each new ping while the app is open (not the ones already there, not your own). Trims long lists. */
      watchPings: function (cb) {
        var me = current, offs = [];
        this.pingDocs().forEach(function (id) {
          var first = true, known = {};
          offs.push(db.collection("ping").doc(id).onSnapshot(function (snap) {
            var items = snap.exists ? snap.data().items || [] : [];
            items.forEach(function (it) {
              var k = it.at + "_" + it.byUid;
              if (known[k]) return;
              known[k] = true;
              if (!first && it.byUid !== me.uid && it.at > now() - 864e5) cb(it);
            });
            first = false;
            if (items.length > 40) snap.ref.update({ items: items.slice(-30), at: now() }).catch(function () {});
          }, function () {}));
        });
        return function () { offs.forEach(function (f) { f(); }); };
      },
      /** What the Android app needs to check for new pings in the background as this person. */
      notifyInfo: function () {
        var u = auth.currentUser;
        return u && current ? { apiKey: cfg.apiKey, projectId: cfg.projectId, uid: u.uid, refreshToken: u.refreshToken, docs: this.pingDocs(),
          emulator: !!(window.EZ_CONFIG || {}).useEmulators } : null;
      },
      /** Everyone's profile pictures: { uid: dataUrl }. */
      /** Everyone's picture, name and mobile number (the team contact list): { uid: {photo, name, phone} }. */
      watchAvatars: function (cb) {
        return db.collection("avatars").onSnapshot(function (snap) {
          var m = {};
          snap.docs.forEach(function (d) { m[d.id] = d.data(); });
          cb(m);
        }, function () { cb({}); });
      },
      /** Full-quality profile photo (the staff file); the person and admins can read it. */
      savePhotoFull: function (data) {
        return db.collection("photos").doc(current.uid).set({ data: data, at: now() }).catch(function (e) { throw friendly(e); });
      },
      getStaffNotes: function (uid) {
        return db.collection("staffnotes").doc(uid).get().then(function (d) { return d.exists ? d.data().text || "" : ""; }).catch(function () { return ""; });
      },
      getPhotoFull: function (uid) {
        return db.collection("photos").doc(uid).get().then(function (d) { return d.exists ? d.data().data : ""; });
      },
      /** Everyone's name and mobile (team contacts, all staff see it; no photos): { uid: {name, phone} }. */
      watchContacts: function (cb) {
        return db.collection("contacts").onSnapshot(function (snap) {
          var m = {};
          snap.docs.forEach(function (d) { m[d.id] = d.data(); });
          cb(m);
        }, function () { cb({}); });
      },
      /** Keeps this person's entries up to date (only once they are allowed in): photo for admins, name + number for everyone. */
      /** mgmt = management (monitors only): their number is kept out of the team list and the office's photo list. */
      syncAvatar: function (mgmt) {
        if (!current || current.active === false) return Promise.resolve();
        if (mgmt === undefined) mgmt = current.monitor === true || current.ceo === true;
        var a = { name: current.name || "", phone: mgmt ? "" : current.phone || "", at: now() };
        if (typeof current.photo === "string" && current.photo.length < 80000) a.photo = current.photo;
        return Promise.all([
          db.collection("avatars").doc(current.uid).set(a).catch(function () {}),
          db.collection("contacts").doc(current.uid).set({ name: mgmt ? "" : a.name, phone: a.phone, at: a.at }).catch(function () {})
        ]);
      },
      /** EZ Management: after ticking / unticking "Management", take the number out of (or put it back in) the team list. */
      syncContact: function (u, mgmt) {
        var t = now();
        return Promise.all([
          db.collection("contacts").doc(u.uid).set({ name: mgmt ? "" : u.name || "", phone: mgmt ? "" : u.phone || "", at: t }).catch(function () {}),
          db.collection("avatars").doc(u.uid).set({ name: u.name || "", phone: mgmt ? "" : u.phone || "", at: t }, { merge: true }).catch(function () {})
        ]);
      },
      watchPay: function (cb) {
        return db.collection("pay").onSnapshot(function (snap) {
          var m = {};
          snap.docs.forEach(function (d) { m[d.id] = d.data(); });
          cb(m);
        }, function () { cb({}); });
      },
      setPay: function (uid, fields) {
        fields.updatedAt = now();
        fields.updatedBy = current.name;
        return db.collection("pay").doc(uid).set(fields, { merge: true }).catch(function (e) { throw friendly(e); });
      },

      // ---- attendance: one entry per stay at a warehouse ----
      watchAttendance: function (scope, fromDate, cb) {
        var q = scope === "all" ? db.collection("attendance").where("date", ">=", fromDate)
          : db.collection("attendance").where("ownerUid", "==", current.uid);
        return q.onSnapshot(function (snap) { cb(list(snap)); }, function (e) { cb([], friendly(e)); });
      },
      /** Clock in now. The tap time is checked against Google's clock by the security rules. */
      clockIn: function (warehouse, loc, date) {
        var ref = db.collection("attendance").doc(), t = now();
        return ref.set({
          ownerUid: current.uid, staffName: current.name, date: date, warehouse: warehouse,
          inAt: t, inServer: firebase.firestore.FieldValue.serverTimestamp(), inLoc: loc || null,
          outAt: null, outLoc: null, source: "self", createdAt: t
        }).then(function () { return ref.id; }).catch(function (e) { throw clockError(e); });
      },
      /** Clock out now; outWarehouse is set when the person finishes at a different warehouse. */
      clockOut: function (id, loc, outWarehouse) {
        var f = { outAt: now(), outServer: firebase.firestore.FieldValue.serverTimestamp(), outLoc: loc || null, updatedAt: now() };
        if (outWarehouse) f.outWarehouse = outWarehouse;
        return db.collection("attendance").doc(id).update(f).catch(function (e) { throw clockError(e); });
      },
      /** 8.9.168 strict working day: signed out at the end of the 10 hours (at = that moment). own = this person's phone; otherwise an
       *  office phone does it for someone whose app is closed – in a transaction, so only the first one does it. Resolves true when done here. */
      autoOut: function (id, at, own) {
        var ref = db.collection("attendance").doc(id), f = { outAt: at, outServer: firebase.firestore.FieldValue.serverTimestamp(), outLoc: { auto: "end" }, updatedAt: now() };
        if (own) return ref.update(f).then(function () { return true; });
        return db.runTransaction(function (t) {
          return t.get(ref).then(function (s) { if (!s.exists || s.data().outAt) return false; t.update(ref, f); return true; });
        });
      },
      /** Leave one warehouse and start at another in one step. */
      switchWarehouse: function (openId, warehouse, loc, date, at) {
        // 8.9.46: at = when they really arrived (auto switch after 15 min there); the rules allow up to 12 hours back
        var batch = db.batch(), t = at || now(), ref = db.collection("attendance").doc();
        var ts = firebase.firestore.FieldValue.serverTimestamp();
        batch.update(db.collection("attendance").doc(openId), { outAt: t, outServer: ts, outLoc: loc || null, updatedAt: t });
        batch.set(ref, { ownerUid: current.uid, staffName: current.name, date: date, warehouse: warehouse, inAt: t, inServer: ts,
          inLoc: loc || null, outAt: null, outLoc: null, source: "self", createdAt: t });
        return batch.commit().catch(function (e) { throw clockError(e); });
      },
      /** A supervisor adds or corrects an entry for someone else. */
      saveAttendance: function (entry) {
        var e = clean(entry), ref = e.id ? db.collection("attendance").doc(e.id) : db.collection("attendance").doc();
        delete e.id;
        if (!entry.id) { e.createdAt = now(); e.source = "supervisor"; }
        e.editedBy = current.name;
        e.editedAt = now();
        return ref.set(e).then(function () { return ref.id; }).catch(function (x) { throw friendly(x); });
      },
      deleteAttendance: function (id) {
        return db.collection("attendance").doc(id).delete().catch(function (e) { throw friendly(e); });
      },

      // ---- overtime per person per day ----
      watchOt: function (scope, cb) {
        var q = scope === "all" ? db.collection("ot") : db.collection("ot").where("ownerUid", "==", current.uid);
        return q.onSnapshot(function (snap) { cb(list(snap)); }, function (e) { cb([], friendly(e)); });
      },
      /** Records the worked time and OT for a day (waiting for approval). */
      saveOtDay: function (day, strict) {
        var id = day.ownerUid + "_" + day.date, d = clean(day);
        d.updatedAt = now();
        return db.collection("ot").doc(id).set(d).catch(function (e) { if (strict) throw friendly(e); /* already decided: leave it */ });
      },
      /** step = true for the in-between steps (checked, CEO): they don't count as the final decision. */
      decideOt: function (id, fields, step) {
        if (!step) {
          fields.decidedBy = current.name;
          fields.decidedByUid = current.uid;
          fields.decidedAt = now();
        }
        return db.collection("ot").doc(id).update(fields).then(function () {
          if (step) return; // the person hears about the final decision only
          var owner = id.split("_")[0], date = id.slice(owner.length + 1);
          store.ping([owner], { title: "Overtime on " + date + " " + (fields.status === "approved" ? "approved" : fields.status), body: fields.note || "", href: "#/time" });
        }).catch(function (e) { throw friendly(e); });
      },

      // ---- photos ----
      savePhoto: function (claimId, dataUrl) {
        var ref = db.collection("photos").doc();
        return ref.set({ data: dataUrl, ownerUid: current.uid, createdAt: now() }).then(function () { return ref.id; })
          .catch(function (e) { throw friendly(e); });
      },
      getPhoto: function (claimId, photoId) {
        if (!photoId) return Promise.resolve(null);
        return db.collection("photos").doc(photoId).get().then(function (s) { return s.exists ? s.data().data : null; })
          .catch(function () { return idbGet(photoId); });
      },

      // ---- one-time upload of what was saved on this phone before going online ----
      localData: function () {
        if (localStorage.getItem("ezfuel-uploaded")) return null;
        var bills = [], claims = [], counter = null;
        try {
          bills = JSON.parse(localStorage.getItem("ezfuel-bills")) || [];
          claims = JSON.parse(localStorage.getItem("ezfuel-claims")) || [];
          counter = JSON.parse(localStorage.getItem("ezfuel-counter"));
        } catch (e) {}
        claims = claims.filter(function (c) { return c.status !== "draft"; });
        return bills.length || claims.length ? { bills: bills, claims: claims, counter: counter } : null;
      },
      skipUpload: function () {
        localStorage.setItem("ezfuel-uploaded", "skipped");
      },
      uploadLocal: function (progress) {
        var data = this.localData();
        if (!data) return Promise.resolve(0);
        var photoMap = {}, billMap = {}, claimMap = {}, done = 0, total = data.bills.length + data.claims.length;
        function step() { done++; if (progress) progress(done, total); }
        var chain = Promise.resolve();
        data.bills.forEach(function (b) {
          chain = chain.then(function () {
            return (b.photoId ? idbGet(b.photoId) : Promise.resolve(null)).then(function (img) {
              if (!img) return null;
              var ref = db.collection("photos").doc();
              return ref.set({ data: img, ownerUid: current.uid, createdAt: now() }).then(function () { photoMap[b.photoId] = ref.id; });
            }).then(function () {
              var ref = db.collection("bills").doc();
              billMap[b.id] = ref.id;
              return ref.set({ ownerUid: current.uid, driverName: current.name, date: b.date, station: b.station || "", odometer: Number(b.odometer) || 0,
                litres: Number(b.litres) || 0, amount: Number(b.amount) || 0, photoId: photoMap[b.photoId] || "", claimId: null, createdAt: b.createdAt || now(), updatedAt: now() });
            }).then(step);
          });
        });
        data.claims.forEach(function (c) {
          chain = chain.then(function () {
            var ref = db.collection("claims").doc(), x = clean(c);
            delete x.id;
            x.ownerUid = current.uid;
            ["driverName:name", "employeeId:employeeId", "department:department", "vehicle:vehicle"].forEach(function (k) {
              var f = k.split(":");
              if (!x[f[0]]) x[f[0]] = current[f[1]] || "";
            });
            x.billIds = (c.billIds || []).map(function (id) { return billMap[id]; }).filter(Boolean);
            x.receipts = (c.receipts || []).map(function (r) { var y = clean(r); y.id = billMap[r.id] || r.id; y.photoId = photoMap[r.photoId] || ""; return y; });
            x.totals = totals(x.receipts);
            x.updatedAt = now();
            // only the office marks claims paid online: a claim paid on the phone comes in as waiting, with a note
            if (x.status !== "submitted") {
              x.history = (x.history || []).concat([{ status: "submitted", action: "upload", byUid: current.uid, byName: current.name, at: now(),
                note: "Uploaded from the phone. The driver had marked it paid" + (x.paidAmount ? " (" + Number(x.paidAmount).toFixed(3) + " KD)" : "") + "; the office should confirm." }]);
            }
            x.status = "submitted";
            delete x.paidAt;
            delete x.paidAmount;
            delete x.paidRef;
            delete x.paidBy;
            claimMap[c.id] = ref.id;
            var batch = db.batch();
            batch.set(ref, x);
            x.billIds.forEach(function (bid) { batch.update(db.collection("bills").doc(bid), { claimId: ref.id }); });
            return batch.commit().then(step);
          });
        });
        return chain.then(function () {
          var year = new Date().getFullYear();
          if (data.counter && data.counter.year === year) {
            return db.collection("counters").doc(current.uid).set({ year: year, next: data.counter.next });
          }
        }).then(function () {
          localStorage.setItem("ezfuel-uploaded", String(now()));
          return total;
        }).catch(function (e) { throw friendly(e); });
      }
    };
    return store;
  }

  var cfg = window.EZ_CONFIG || {};
  var store = cfg.firebase && window.firebase ? FirebaseStore(cfg.firebase) : LocalStore();
  store.STATUS = STATUS;
  store.ROLE_LABELS = ROLE_LABELS;
  store.ACTIONS = ACTIONS;
  store.can = can;
  store.isStaff = isStaff;
  store.totals = totals;
  window.EZStore = store;
})();

/* 8.9.111: full refresh of the app files on every phone */
