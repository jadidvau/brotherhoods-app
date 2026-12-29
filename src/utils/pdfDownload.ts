import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { jsPDF } from 'jspdf';

export interface PdfSaveResult {
  saved: boolean;
  filename: string;
  location: 'documents' | 'cache' | 'browser';
  uri?: string;
}

function sanitizeFilename(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  const base = cleaned || 'brotherhoods-document';
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
}

function extractBase64FromPdf(doc: jsPDF): string {
  const dataUri = doc.output('datauristring');
  const commaIdx = dataUri.indexOf(',');
  return commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : dataUri;
}

/**
 * Reliable cross-platform PDF download/save handler.
 * - Native Android (Capacitor): writes base64 PDF to Directory.Documents (with Directory.Cache fallback)
 *   and opens the native Share/Open sheet via @capacitor/share.
 * - Web / Browser: triggers standard doc.save(filename).
 */
export async function saveAndSharePdf(
  doc: jsPDF,
  filename: string,
  lang: 'en' | 'bn' = 'en'
): Promise<PdfSaveResult> {
  const safeFilename = sanitizeFilename(filename);

  if (!Capacitor.isNativePlatform()) {
    doc.save(safeFilename);
    return {
      saved: true,
      filename: safeFilename,
      location: 'browser',
    };
  }

  const base64Data = extractBase64FromPdf(doc);
  let location: 'documents' | 'cache' = 'documents';
  let fileUri = '';

  try {
    const res = await Filesystem.writeFile({
      path: safeFilename,
      data: base64Data,
      directory: Directory.Documents,
      recursive: true,
    });
    fileUri = res.uri;
    location = 'documents';
  } catch {
    const fallbackRes = await Filesystem.writeFile({
      path: safeFilename,
      data: base64Data,
      directory: Directory.Cache,
      recursive: true,
    });
    fileUri = fallbackRes.uri;
    location = 'cache';
  }

  if (fileUri) {
    try {
      const canShare = await Share.canShare();
      if (canShare.value) {
        await Share.share({
          title: safeFilename,
          text:
            lang === 'bn'
              ? `Brotherhood'S PDF: ${safeFilename}`
              : `Brotherhood'S PDF: ${safeFilename}`,
          url: fileUri,
          dialogTitle:
            lang === 'bn' ? 'PDF খুলুন বা শেয়ার করুন' : 'Open or Share PDF',
        });
      }
    } catch {
      // User cancelled share sheet or device lacks viewer — file is already saved.
    }
  }

  return {
    saved: true,
    filename: safeFilename,
    location,
    uri: fileUri,
  };
}
