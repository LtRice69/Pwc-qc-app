package com.premierwoodworking.qc;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * PWC Shop: print a PDF through Android's own print screen (it finds the Wi-Fi printers),
 * and save a PDF into Download/PWC QC/<job> on the tablet.
 * JS: Capacitor.Plugins.PwcPrint.printPdf({b64, name, media}) / savePdf({b64, name, folder})
 */
@CapacitorPlugin(name = "PwcPrint")
public class PwcPrintPlugin extends Plugin {

    private static String clean(String s, String def) {
        if (s == null) return def;
        s = s.replaceAll("[\\\\/:*?\"<>|]+", "-").trim();
        return s.isEmpty() ? def : s;
    }

    /** paper to start with: pallet labels are 4 x 6 or 4 x 2-1/8, everything else is Letter */
    private static PrintAttributes.MediaSize size(String media) {
        if ("4x6".equals(media)) return PrintAttributes.MediaSize.NA_INDEX_4X6;
        if ("dymo".equals(media)) return new PrintAttributes.MediaSize("PWC_4X2", "Label 4 x 2-1/8", 4000, 2125);
        return PrintAttributes.MediaSize.NA_LETTER;
    }

    @PluginMethod
    public void printPdf(final PluginCall call) {
        final String b64 = call.getString("b64");
        final String name = clean(call.getString("name"), "PWC QC");
        final String media = call.getString("media", "");
        if (b64 == null || b64.isEmpty()) { call.reject("No PDF to print."); return; }
        try {
            final File f = new File(getContext().getCacheDir(), "pwc_print.pdf");
            try (FileOutputStream o = new FileOutputStream(f)) { o.write(Base64.decode(b64, Base64.DEFAULT)); }
            getActivity().runOnUiThread(new Runnable() {
                @Override public void run() {
                    try {
                        PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                        if (pm == null) { call.reject("This tablet has no print service."); return; }
                        PrintAttributes at = new PrintAttributes.Builder().setMediaSize(size(media)).build();
                        pm.print(name, new PdfAdapter(f, name), at);
                        call.resolve();
                    } catch (Exception e) { call.reject(e.getMessage() == null ? "Print failed." : e.getMessage()); }
                }
            });
        } catch (Exception e) { call.reject(e.getMessage() == null ? "Print failed." : e.getMessage()); }
    }

    @PluginMethod
    public void savePdf(PluginCall call) {
        String b64 = call.getString("b64");
        String name = clean(call.getString("name"), "PWC_QC.pdf");
        String folder = clean(call.getString("folder"), "");
        if (b64 == null || b64.isEmpty()) { call.reject("No PDF to save."); return; }
        String rel = Environment.DIRECTORY_DOWNLOADS + "/PWC QC" + (folder.isEmpty() ? "" : "/" + folder);
        try {
            byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver cr = getContext().getContentResolver();
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf");
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, rel);
                Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) { call.reject("The tablet did not let the app save the file."); return; }
                try (OutputStream o = cr.openOutputStream(uri)) { if (o == null) { call.reject("Could not open the file."); return; } o.write(bytes); }
            } else {
                /* older Android: the app's own Documents folder (no permission needed) */
                File dir = new File(getContext().getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS), "PWC QC" + (folder.isEmpty() ? "" : "/" + folder));
                if (!dir.exists() && !dir.mkdirs()) { call.reject("Could not make the folder."); return; }
                try (FileOutputStream o = new FileOutputStream(new File(dir, name))) { o.write(bytes); }
                rel = dir.getAbsolutePath();
            }
            JSObject r = new JSObject(); r.put("folder", rel); r.put("name", name); call.resolve(r);
        } catch (Exception e) { call.reject(e.getMessage() == null ? "Save failed." : e.getMessage()); }
    }

    /** Hands the PDF file to the print screen as it is. */
    private static class PdfAdapter extends PrintDocumentAdapter {
        private final File file; private final String name;
        PdfAdapter(File file, String name) { this.file = file; this.name = name; }

        @Override
        public void onLayout(PrintAttributes oldA, PrintAttributes newA, CancellationSignal cancel, LayoutResultCallback cb, Bundle extras) {
            if (cancel.isCanceled()) { cb.onLayoutCancelled(); return; }
            PrintDocumentInfo info = new PrintDocumentInfo.Builder(name + ".pdf")
                .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                .setPageCount(PrintDocumentInfo.PAGE_COUNT_UNKNOWN).build();
            cb.onLayoutFinished(info, !newA.equals(oldA));
        }

        @Override
        public void onWrite(PageRange[] pages, ParcelFileDescriptor dest, CancellationSignal cancel, WriteResultCallback cb) {
            try (InputStream in = new FileInputStream(file); OutputStream out = new FileOutputStream(dest.getFileDescriptor())) {
                byte[] buf = new byte[16384]; int n;
                while ((n = in.read(buf)) >= 0) { if (cancel.isCanceled()) { cb.onWriteCancelled(); return; } out.write(buf, 0, n); }
                cb.onWriteFinished(new PageRange[] { PageRange.ALL_PAGES });
            } catch (Exception e) { cb.onWriteFailed(e.getMessage()); }
        }
    }
}
