package com.premierwoodworking.qc;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PwcPrintPlugin.class);
        registerPlugin(PwcSpeechPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
