package com.ezstorage.fuel;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Finds new pop-up notifications for one person: reads ping/{uid} and the group documents (ping/_all, _staff,
 * _office, _managers, _admin) the web app chose for this person's role, and returns the items not shown before.
 * No Android classes here, so it can be tested on a normal computer against the Firebase emulator.
 */
public class NotifyCheck {
    public static class Item {
        public final long at;
        public final String byUid, byName, title, body, href;
        /** "high": urgent (heads-up pop-up with sound), e.g. overtime the CEO approved, for HR. */
        public String prio = "";

        Item(long at, String byUid, String byName, String title, String body, String href) {
            this.at = at;
            this.byUid = byUid;
            this.byName = byName;
            this.title = title;
            this.body = body;
            this.href = href;
        }

        public String key() {
            return at + "_" + byUid;
        }
    }

    private final TrackSender api;
    private final String uid;
    private final List<String> docs;

    public NotifyCheck(TrackSender api, String uid, List<String> docs) {
        this.api = api;
        this.uid = uid;
        this.docs = docs;
    }

    private static String s(JSONObject f, String k) {
        JSONObject v = f.optJSONObject(k);
        return v == null ? "" : v.optString("stringValue", "");
    }

    private static long n(JSONObject f, String k) {
        JSONObject v = f.optJSONObject(k);
        if (v == null) return 0;
        if (v.has("integerValue")) return Long.parseLong(v.optString("integerValue", "0"));
        return (long) v.optDouble("doubleValue", 0);
    }

    /** Items in a Firestore REST document (fields.items.arrayValue.values[].mapValue.fields). */
    public static List<Item> items(JSONObject doc) {
        List<Item> out = new ArrayList<>();
        if (doc == null) return out;
        JSONObject fields = doc.optJSONObject("fields");
        JSONObject items = fields == null ? null : fields.optJSONObject("items");
        JSONObject arr = items == null ? null : items.optJSONObject("arrayValue");
        JSONArray vals = arr == null ? null : arr.optJSONArray("values");
        if (vals == null) return out;
        for (int i = 0; i < vals.length(); i++) {
            JSONObject m = vals.optJSONObject(i);
            JSONObject f = m == null || m.optJSONObject("mapValue") == null ? null : m.optJSONObject("mapValue").optJSONObject("fields");
            if (f == null) continue;
            Item it = new Item(n(f, "at"), s(f, "byUid"), s(f, "byName"), s(f, "title"), s(f, "body"), s(f, "href"));
            it.prio = s(f, "prio");
            out.add(it);
        }
        return out;
    }

    /**
     * New items: not by this person, not seen before, newer than {@code since} and not older than 2 days.
     * {@code seen} is updated with every item looked at (so a later check doesn't show them again).
     */
    public List<Item> fresh(Set<String> seen, long since) throws Exception {
        List<Item> out = new ArrayList<>();
        long oldest = Math.max(since, System.currentTimeMillis() - 2 * 86400000L);
        for (String d : docs) {
            for (Item it : items(api.getDoc("ping/" + d))) {
                if (seen.contains(it.key())) continue;
                seen.add(it.key());
                if (uid.equals(it.byUid) || it.at < oldest || it.title.isEmpty()) continue;
                out.add(it);
            }
        }
        return out;
    }

    /** Keeps the newest {@code max} keys (keys start with the time, so they sort by age). */
    public static Set<String> trim(Set<String> seen, int max) {
        if (seen.size() <= max) return seen;
        List<String> l = new ArrayList<>(seen);
        java.util.Collections.sort(l);
        return new LinkedHashSet<>(l.subList(l.size() - max, l.size()));
    }
}
