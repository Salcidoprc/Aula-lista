/** "0.30" se ve "+0.30" y "-0.20" se ve "−0.20" (RN-131: los puntos extra pueden restar). */
export function conSigno(texto: string): string {
  return texto.startsWith('-') ? `−${texto.slice(1)}` : `+${texto}`;
}
