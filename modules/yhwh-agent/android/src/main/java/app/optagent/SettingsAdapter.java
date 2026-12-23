package app.optagent;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.Arrays;
import java.util.Iterator;
import org.json.JSONObject;

/** Persist the approved visual overlay separately from file-manager data. */
public final class SettingsAdapter {
    private static SharedPreferences store(Context context) {
        return context.getSharedPreferences("yhwh.agent.overlay",Context.MODE_PRIVATE);
    }

    public static String read(Context context) {
        return store(context).getString("options","{}");
    }

    private static boolean within(Object value,int min,int max) {
        if (!(value instanceof Number)) return false;
        double n=((Number)value).doubleValue();
        return n>=min && n<=max;
    }

    private static boolean allowed(String key,Object value) {
        switch(key) {
            case "theme": return Arrays.asList("ocean","forest","plum","black").contains(value);
            case "accent": return value instanceof String && ((String)value).matches("#[0-9a-fA-F]{6}");
            case "headingSize": return within(value,20,44);
            case "buttonSize": return within(value,46,86);
            case "iconSize": return within(value,16,32);
            case "labelSize": return within(value,13,23);
            case "homeFirst": case "showArt": case "showGreeting": case "showDate":
            case "showClock": case "showProgress": case "clock24": return value instanceof Boolean;
            default: return false;
        }
    }

    public static boolean apply(Context context,String json) {
        if (json==null || json.length()>2048) return false;
        try {
            JSONObject values=new JSONObject(json);
            Iterator<String> keys=values.keys();
            while (keys.hasNext()) {
                String key=keys.next();
                if (!allowed(key,values.get(key))) return false;
            }
            String normalized=values.toString();
            return normalized.equals(read(context)) || store(context).edit().putString("options",normalized).commit();
        } catch (Exception e) { return false; }
    }
}
