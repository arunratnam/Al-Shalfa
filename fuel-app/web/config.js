/*
 * EZ Storage Fuel Expense app settings.
 *
 * Connected to the company's Firebase project "ezfuel-20933" (online version: one admin, all drivers).
 * Set `firebase: null` to build the offline version, where data stays on each phone.
 */
window.EZ_CONFIG = {
  firebase: {
    apiKey: "AIzaSyDdahN8JW00Y5_NFOdAHE4qb9r6ms6lJyk",
    authDomain: "ezfuel-20933.firebaseapp.com",
    projectId: "ezfuel-20933",
    storageBucket: "ezfuel-20933.firebasestorage.app",
    messagingSenderId: "996581712381",
    appId: "1:996581712381:web:3d530d3d26d2b04c80f994"
  },

  // Google Maps for the Live map. Restricted in Google Cloud to app.ez-storages.com, the old address and the Android app, so it can be public.
  // The admin can replace it in Company settings.
  mapsKey: "AIzaSyAhttQVTyZn6-jDKTcUkfYNS-9nbWuh3dE",

  appName: "EZ-STORAGES",
  companyName: "EZ Storage",
  contactEmail: "sales@ezstorages.com",
  // the Android app downloads newer app files from here (online updates, no new APK needed)
  updateUrl: "https://app.ez-storages.com/",
  // customer proposals (Inquiries & jobs): letterhead details; the PDF artwork is in img/proposal/
  proposal: {
    "legalName": "EASY GLOBAL STORAGE AND WAREHOUSING COMPANY W.L.L",
    "brandTitle": "EASY GLOBAL",
    "brandSub": "STORAGE AND WAREHOUSING COMPANY W.L.L",
    "storeAddress": [
      "Al Ardiya Warehouses Area,",
      "Commercial Building, G/FLOOR 01,",
      "Block No. 2, Building No. 271,",
      "Ardiya, State of Kuwait."
    ],
    "office": [
      "Office-1928 Safat: 13020, Kuwait",
      "Sama Tower – 2nd Floor",
      "Al Soor Street, Kuwait City"
    ],
    "phone": "+965 67050911",
    "email": "sales@ezstorages.com",
    "web": "www.ezstorages.com",
    "artwork": true,
    "notes": [
      "Offloading charges for a 40FT container will be charged at KD 50.000 per container and will be invoiced separately if the service is utilized."
    ],
    "docs": [
      "Copy of the individual civil ID with authorized Company signatory",
      "Copy of commercial license.",
      "Copy of the company contract.",
      "Copy of company Civil ID number.",
      "Copy of authenticated signature form from the Kuwait Chamber of Commerce & Industry.",
      "Recent Certificate from the Chamber of Commerce stating the company's name and duly authorized Person to sign on behalf of company.",
      "Letter authorizing Persons to receive and ship on behalf of your company with the civil ID numbers, Signed by an Authorized Signatory with the following information of the staff (Name, Title, Email, and Mobile Number of Each Person)."
    ],
    "refPrefix": "EZ-JO-"
  },
  formTitle: "Fuel Expense Submission Form",
  docNo: "EZ-OPS-FUEL-002",
  docVersion: "01",
  currency: "KD",
  departments: ["Operations", "Logistics", "Warehouse", "Delivery", "Sales", "Administration"],
  maxReceipts: 30
};

/* 8.9.111: full refresh of the app files on every phone */
