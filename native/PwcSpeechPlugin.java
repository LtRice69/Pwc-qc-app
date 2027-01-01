package com.premierwoodworking.qc;

import android.app.Activity;
import android.content.Intent;
import android.speech.RecognizerIntent;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;

/**
 * PWC Shop: speak a note. Opens Android's own voice typing screen, so the app itself needs no microphone permission.
 * JS: Capacitor.Plugins.PwcSpeech.listen() -> {text}, text is empty when nothing was said. Rejects when the tablet has no voice typing.
 */
@CapacitorPlugin(name = "PwcSpeech")
public class PwcSpeechPlugin extends Plugin {

    @PluginMethod
    public void listen(PluginCall call) {
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-US");
        i.putExtra(RecognizerIntent.EXTRA_PROMPT, "Say the note");
        try { startActivityForResult(call, i, "heard"); }
        catch (Exception e) { call.reject("This tablet has no voice typing."); }
    }

    @ActivityCallback
    private void heard(PluginCall call, ActivityResult result) {
        if (call == null) return;
        int c = result.getResultCode();
        if (c != Activity.RESULT_OK && c != Activity.RESULT_CANCELED && c != RecognizerIntent.RESULT_NO_MATCH) { call.reject("Voice typing did not work."); return; }
        ArrayList<String> t = result.getData() == null ? null : result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        JSObject r = new JSObject(); r.put("text", t == null || t.isEmpty() ? "" : t.get(0)); call.resolve(r);
    }
}
