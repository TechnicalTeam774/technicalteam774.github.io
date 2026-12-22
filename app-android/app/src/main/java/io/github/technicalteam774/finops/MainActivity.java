package io.github.technicalteam774.finops;

import android.accounts.Account;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Set;
import java.util.concurrent.Executor;

/**
 * The app's one screen: the live portal in an Android WebView (not Chrome),
 * plus a small native bridge ("KFONative") the page uses for things a web
 * page can't do inside an app. The bridge only answers pages of the portal's
 * own site. No data is kept by the app itself; the portal keeps its data as
 * in the browser (this WebView's storage, the team database, the team sheet).
 */
public class MainActivity extends ComponentActivity {
    private static final String ORIGIN = "https://" + BuildConfig.HOST;
    private WebView web;
    private View splash, offline;
    private ValueCallback<Uri[]> pendingFiles;
    private Pending pendingAuth;
    private ActivityResultLauncher<Intent> fileLauncher;
    private ActivityResultLauncher<IntentSenderRequest> authLauncher;
    private Executor main;

    /** one bridge call waiting for an answer */
    private static final class Pending {
        final JavaScriptReplyProxy reply; final int id; final String scope;
        Pending(JavaScriptReplyProxy r, int i, String s) { reply = r; id = i; scope = s; }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        main = getMainExecutor();
        int brand = getColor(R.color.brand);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(brand);
        web = new WebView(this);
        web.setBackgroundColor(brand);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        splash = makeSplash(brand); root.addView(splash, new FrameLayout.LayoutParams(-1, -1));
        offline = makeOffline(brand); offline.setVisibility(View.GONE); root.addView(offline, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets b = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.ime() | WindowInsetsCompat.Type.displayCutout());
            v.setPadding(b.left, b.top, b.right, b.bottom);
            return WindowInsetsCompat.CONSUMED;
        });

        fileLauncher = registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), r -> {
            if (pendingFiles == null) return;
            Uri[] out = null;
            Intent d = r.getData();
            if (r.getResultCode() == Activity.RESULT_OK && d != null) {
                if (d.getClipData() != null) {
                    out = new Uri[d.getClipData().getItemCount()];
                    for (int i = 0; i < out.length; i++) out[i] = d.getClipData().getItemAt(i).getUri();
                } else if (d.getData() != null) out = new Uri[]{ d.getData() };
            }
            pendingFiles.onReceiveValue(out); pendingFiles = null;
        });
        authLauncher = registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), r -> {
            Pending p = pendingAuth; pendingAuth = null; if (p == null) return;
            try {
                AuthorizationResult a = Identity.getAuthorizationClient(this).getAuthorizationResultFromIntent(r.getData());
                sendToken(p, a);
            } catch (ApiException e) { fail(p.reply, p.id, r.getResultCode() == Activity.RESULT_CANCELED ? "cancelled" : "Google: " + e.getStatusCode()); }
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(false);
        s.setSupportMultipleWindows(false);
        s.setUserAgentString(s.getUserAgentString() + " KFOApp/" + BuildConfig.VERSION_NAME);

        Set<String> rules = Collections.singleton(ORIGIN);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "KFONative", rules, (view, msg, origin, isMain, reply) -> onBridge(msg, reply));
        }
        final String shim = asset("native.js");
        final boolean docStart = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT);
        if (docStart) WebViewCompat.addDocumentStartJavaScript(web, shim, rules);

        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                Uri u = req.getUrl(); String sc = u.getScheme();
                if ("about".equals(sc) || "blob".equals(sc) || "data".equals(sc)) return false;
                if ("https".equals(sc) && BuildConfig.HOST.equals(u.getHost())) return false;
                openOutside(u); return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                /* Google's web sign-in script can't work inside an app; the bridge stands in for it */
                String u = req.getUrl().toString();
                if (u.startsWith("https://accounts.google.com/gsi/client"))
                    return new WebResourceResponse("text/javascript", "utf-8", new ByteArrayInputStream("/* KFOApp: native sign-in */".getBytes(StandardCharsets.UTF_8)));
                if (u.startsWith("https://accounts.google.com/gsi/style"))
                    return new WebResourceResponse("text/css", "utf-8", new ByteArrayInputStream(new byte[0]));
                return null;
            }
            @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap f) {
                if (!docStart) v.evaluateJavascript(shim, null);
            }
            @Override public void onPageFinished(WebView v, String url) {
                if (splash.getVisibility() == View.VISIBLE) splash.animate().alpha(0f).setDuration(250).withEndAction(() -> splash.setVisibility(View.GONE));
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) { offline.setVisibility(View.VISIBLE); splash.setVisibility(View.GONE); }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (pendingFiles != null) pendingFiles.onReceiveValue(null);
                pendingFiles = cb;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try { fileLauncher.launch(i); } catch (ActivityNotFoundException e) { pendingFiles = null; return false; }
                return true;
            }
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                if (offline.getVisibility() == View.VISIBLE || !web.canGoBack()) { moveTaskToBack(true); return; }
                web.goBack();
            }
        });

        if (saved != null) web.restoreState(saved);
        else web.loadUrl(startUrl(getIntent()));
    }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        Uri u = i.getData();
        if (ours(u)) web.loadUrl(u.toString());
    }
    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    /** another app can start this one with any address: only an https page of the site is opened, never javascript: or http: */
    private static boolean ours(Uri u) {
        return u != null && "https".equals(u.getScheme()) && BuildConfig.HOST.equals(u.getHost());
    }

    private String startUrl(Intent i) {
        Uri u = i != null ? i.getData() : null;
        return ours(u) ? u.toString() : BuildConfig.START_URL;
    }

    /* ------------------------------ bridge ------------------------------ */
    private void onBridge(WebMessageCompat msg, JavaScriptReplyProxy reply) {
        int id = 0;
        try {
            JSONObject m = new JSONObject(msg.getData());
            id = m.optInt("id");
            switch (m.optString("op")) {
                case "signin": signIn(reply, id, m.optString("nonce", null)); break;
                case "token": token(reply, id, m.optJSONArray("scopes"), m.optString("hint", "")); break;
                case "save": save(reply, id, m.optString("name", "file"), m.optString("mime", "application/octet-stream"), m.optString("b64", "")); break;
                case "open": openOutside(Uri.parse(m.optString("url"))); ok(reply, id, new JSONObject()); break;
                case "info": ok(reply, id, new JSONObject().put("app", true).put("version", BuildConfig.VERSION_NAME)); break;
                default: fail(reply, id, "unknown");
            }
        } catch (Exception e) { fail(reply, id, String.valueOf(e.getMessage())); }
    }
    private void ok(JavaScriptReplyProxy r, int id, JSONObject data) {
        try { r.postMessage(new JSONObject().put("id", id).put("ok", true).put("data", data).toString()); } catch (Exception ignored) {}
    }
    private void fail(JavaScriptReplyProxy r, int id, String why) {
        try { r.postMessage(new JSONObject().put("id", id).put("ok", false).put("error", why).toString()); } catch (Exception ignored) {}
    }

    /** Google sign-in with an account on the phone: an ID token for the portal's Google client, with the portal's nonce. */
    private void signIn(JavaScriptReplyProxy reply, int id, String nonce) {
        GetSignInWithGoogleOption.Builder b = new GetSignInWithGoogleOption.Builder(BuildConfig.WEB_CLIENT_ID);
        if (nonce != null && !nonce.isEmpty()) b.setNonce(nonce);
        GetCredentialRequest req = new GetCredentialRequest.Builder().addCredentialOption(b.build()).build();
        CredentialManager.create(this).getCredentialAsync(this, req, new CancellationSignal(), main,
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override public void onResult(GetCredentialResponse r) {
                    Credential c = r.getCredential();
                    if (c instanceof CustomCredential && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(c.getType())) {
                        try {
                            GoogleIdTokenCredential g = GoogleIdTokenCredential.createFrom(c.getData());
                            ok(reply, id, new JSONObject().put("idToken", g.getIdToken()).put("email", g.getId()));
                        } catch (Exception e) { fail(reply, id, "token"); }
                    } else fail(reply, id, "type");
                }
                @Override public void onError(GetCredentialException e) {
                    fail(reply, id, e instanceof GetCredentialCancellationException ? "cancelled" : e.getClass().getSimpleName() + ": " + e.getMessage());
                }
            });
    }

    /** An access token for Google APIs (Sheets, Drive, Gmail) for the scopes the page asks for. */
    private void token(JavaScriptReplyProxy reply, int id, JSONArray scopes, String hint) throws Exception {
        List<Scope> list = new ArrayList<>(); StringBuilder all = new StringBuilder();
        for (int i = 0; scopes != null && i < scopes.length(); i++) {
            String sc = scopes.getString(i); if (sc.isEmpty()) continue;
            list.add(new Scope(sc)); all.append(all.length() > 0 ? " " : "").append(sc);
        }
        if (list.isEmpty()) { fail(reply, id, "no scopes"); return; }
        AuthorizationRequest.Builder b = AuthorizationRequest.builder().setRequestedScopes(list);
        if (hint != null && hint.contains("@")) b.setAccount(new Account(hint, "com.google"));
        Pending p = new Pending(reply, id, all.toString());
        Identity.getAuthorizationClient(this).authorize(b.build())
            .addOnSuccessListener(main, res -> {
                if (res.hasResolution()) {
                    PendingIntent pi = res.getPendingIntent();
                    if (pi == null) { fail(reply, id, "no consent screen"); return; }
                    if (pendingAuth != null) fail(pendingAuth.reply, pendingAuth.id, "cancelled");
                    pendingAuth = p;
                    authLauncher.launch(new IntentSenderRequest.Builder(pi.getIntentSender()).build());
                } else sendToken(p, res);
            })
            .addOnFailureListener(main, e -> fail(reply, id, "Google: " + e.getMessage()));
    }
    private void sendToken(Pending p, AuthorizationResult a) {
        if (a == null || a.getAccessToken() == null) { fail(p.reply, p.id, "no token"); return; }
        StringBuilder granted = new StringBuilder();
        for (String sc : a.getGrantedScopes()) granted.append(granted.length() > 0 ? " " : "").append(sc);
        try { ok(p.reply, p.id, new JSONObject().put("token", a.getAccessToken()).put("scope", granted.length() > 0 ? granted.toString() : p.scope).put("expiresIn", 3300)); }
        catch (Exception e) { fail(p.reply, p.id, "json"); }
    }

    /** A file the page made (Excel, CSV…) goes to Downloads/Kashier FinOps. */
    private void save(JavaScriptReplyProxy reply, int id, String name, String mime, String b64) {
        try {
            byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
            String safe = name.replaceAll("[\\\\/:*?\"<>|]", "_");
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.DISPLAY_NAME, safe);
            v.put(MediaStore.Downloads.MIME_TYPE, mime);
            v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Kashier FinOps");
            Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (u == null) throw new IllegalStateException("no space");
            try (OutputStream o = getContentResolver().openOutputStream(u)) { if (o == null) throw new IllegalStateException("write"); o.write(bytes); }
            ok(reply, id, new JSONObject().put("saved", safe));
            new AlertDialog.Builder(this)
                .setTitle("اتحفظ الملف")
                .setMessage(safe + "\n\nDownloads › Kashier FinOps")
                .setPositiveButton("فتح", (d, w) -> openFile(u, mime))
                .setNeutralButton("مشاركة", (d, w) -> {
                    Intent sh = new Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(sh, safe));
                })
                .setNegativeButton("تمام", null)
                .show();
        } catch (Exception e) {
            fail(reply, id, String.valueOf(e.getMessage()));
            Toast.makeText(this, "الملف ما اتحفظش: " + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }
    private void openFile(Uri u, String mime) {
        try { startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(u, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); }
        catch (ActivityNotFoundException e) { Toast.makeText(this, "مفيش أبليكيشن على الموبايل يفتح الملف ده", Toast.LENGTH_LONG).show(); }
    }
    private void openOutside(Uri u) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException ignored) {}
    }

    /* ------------------------------ views ------------------------------ */
    private View makeSplash(int brand) {
        FrameLayout f = new FrameLayout(this); f.setBackgroundColor(brand);
        ImageView i = new ImageView(this); i.setImageResource(R.mipmap.ic_launcher);
        int s = (int) (96 * getResources().getDisplayMetrics().density);
        f.addView(i, new FrameLayout.LayoutParams(s, s, Gravity.CENTER));
        return f;
    }
    private View makeOffline(int brand) {
        LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setGravity(Gravity.CENTER);
        l.setBackgroundColor(brand); int p = (int) (28 * getResources().getDisplayMetrics().density); l.setPadding(p, p, p, p);
        TextView t = new TextView(this); t.setText("مفيش إنترنت"); t.setTextColor(Color.WHITE); t.setTextSize(22); t.setGravity(Gravity.CENTER);
        TextView d = new TextView(this); d.setText("الأبليكيشن محتاج اتصال عشان تدخل وتشوف الداتا."); d.setTextColor(0xCCFFFFFF); d.setTextSize(15); d.setGravity(Gravity.CENTER); d.setPadding(0, p / 3, 0, p);
        Button b = new Button(this); b.setText("حاول تاني");
        b.setOnClickListener(v -> { offline.setVisibility(View.GONE); web.reload(); });
        l.addView(t); l.addView(d); l.addView(b, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return l;
    }
    private String asset(String name) {
        try (InputStream in = getAssets().open(name)) {
            byte[] b = new byte[in.available()]; int n = 0, r;
            while (n < b.length && (r = in.read(b, n, b.length - n)) > 0) n += r;
            return new String(b, 0, n, StandardCharsets.UTF_8);
        } catch (Exception e) { return ""; }
    }
}
