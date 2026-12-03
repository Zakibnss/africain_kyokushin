/**
 * Données des polices standard pdfkit.
 *
 * pdfkit n'expose pas de types pour ces sous-chemins. On déclare uniquement ce
 * dont le backend a besoin : le nom de la police, utilisé par
 * `registerStdFonts()`.
 */
declare module 'pdfkit/standard-fonts/Helvetica' {
  const font: { readonly name: 'Helvetica' };
  export default font;
}

declare module 'pdfkit/standard-fonts/HelveticaBold' {
  const font: { readonly name: 'Helvetica-Bold' };
  export default font;
}

declare module 'pdfkit/standard-fonts/HelveticaOblique' {
  const font: { readonly name: 'Helvetica-Oblique' };
  export default font;
}
