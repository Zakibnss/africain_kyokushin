import PDFDocument from 'pdfkit';
import * as pdfkitModule from 'pdfkit';
import Helvetica from 'pdfkit/standard-fonts/Helvetica';
import HelveticaBold from 'pdfkit/standard-fonts/HelveticaBold';
import HelveticaOblique from 'pdfkit/standard-fonts/HelveticaOblique';

/**
 * Enregistre les polices standard utilisées par les PDF générés par le backend
 * (reçus et rapports financiers).
 *
 * pdfkit charge ces polices via `createRequire(import.meta.url)`, qui ne
 * fonctionne plus dès que le backend est bundlé en un seul fichier (cas du
 * déploiement Vercel). En important explicitement les données de polices, le
 * bundler les embarque et `registerStdFonts()` les rend disponibles au runtime.
 *
 * Selon la variante résolue par le bundler (CommonJS ou ESM), `registerStdFonts`
 * est exposé soit sur le constructeur, soit en export nommé.
 */
type PdfKitRuntime = {
  registerStdFonts?: (...fonts: ReadonlyArray<{ readonly name: string }>) => void;
};

const registerStdFonts =
  (pdfkitModule as unknown as PdfKitRuntime).registerStdFonts ??
  (PDFDocument as unknown as PdfKitRuntime).registerStdFonts;

if (typeof registerStdFonts === 'function') {
  registerStdFonts(Helvetica, HelveticaBold, HelveticaOblique);
}
