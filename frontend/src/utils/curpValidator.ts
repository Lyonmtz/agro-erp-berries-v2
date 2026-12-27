export interface CurpBloque {
  label: string;
  esperado: string;
  valor: string;
  estado: "ok" | "error" | "pendiente";
}

export interface CurpValidacion {
  normalizado: string;
  longitud: number;
  faltan: number;
  valido: boolean;
  bloques: CurpBloque[];
  errores: string[];
}

const ENTIDADES_MX = new Set([
  "AS", "BC", "BS", "CC", "CL", "CM", "CS", "CH", "DF", "DG",
  "GT", "GR", "HG", "JC", "MC", "MN", "MS", "NT", "NL", "OC",
  "PL", "QT", "QR", "SP", "SL", "SR", "TC", "TS", "TL", "VZ",
  "YN", "ZS", "NE",
]);

export function validarCurpVisual(raw: string): CurpValidacion {
  const curp = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 18);
  const len = curp.length;
  const faltan = Math.max(0, 18 - len);
  const errores: string[] = [];

  const b1 = curp.slice(0, 4);
  const b2 = curp.slice(4, 10);
  const b3 = curp.slice(10, 11);
  const b4 = curp.slice(11, 13);
  const b5 = curp.slice(13, 16);
  const b6 = curp.slice(16, 18);

  const b1Ok = b1.length === 4 && /^[A-Z][AEIOUX][A-Z]{2}$/.test(b1);
  if (b1.length === 4 && !b1Ok) {
    errores.push("Primeros 4 caracteres deben ser letras (apellidos y nombre).");
  }

  let b2Ok = false;
  if (b2.length === 6) {
    if (/^\d{6}$/.test(b2)) {
      const mm = Number(b2.slice(2, 4));
      const dd = Number(b2.slice(4, 6));
      b2Ok = mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31;
      if (!b2Ok) errores.push(`Fecha de nacimiento "${b2}" inválida (usa AAMMDD, ej. 950821).`);
    } else {
      errores.push("Posiciones 5–10 deben ser 6 números de fecha (AAMMDD).");
    }
  }

  const b3Ok = b3.length === 1 && (b3 === "H" || b3 === "M");
  if (b3.length === 1 && !b3Ok) {
    errores.push('Posición 11 debe ser "H" (Hombre) o "M" (Mujer).');
  }

  const b4Ok = b4.length === 2 && ENTIDADES_MX.has(b4);
  if (b4.length === 2 && !b4Ok) {
    errores.push(`Entidad "${b4}" no es un código de estado válido en México (ej. JC, HG, NE).`);
  }

  const b5Ok = b5.length === 3 && /^[B-DF-HJ-NP-TV-Z]{3}$/.test(b5);
  if (b5.length === 3 && !b5Ok) {
    errores.push("Posiciones 14–16 deben ser 3 consonantes (sin vocales ni números).");
  }

  const b6Ok = b6.length === 2 && /^[A-Z0-9]\d$/.test(b6);
  if (b6.length === 2 && !b6Ok) {
    errores.push("Últimos 2 caracteres (homoclave) deben ser letra/número + dígito.");
  }

  if (len > 0 && faltan > 0) {
    errores.unshift(`Llevas ${len} de 18 caracteres (te faltan ${faltan}).`);
  }

  const bloques: CurpBloque[] = [
    {
      label: "4 Letras",
      esperado: "ABCD",
      valor: b1,
      estado: b1.length < 4 ? "pendiente" : b1Ok ? "ok" : "error",
    },
    {
      label: "Fecha (AAMMDD)",
      esperado: "950821",
      valor: b2,
      estado: b2.length < 6 ? "pendiente" : b2Ok ? "ok" : "error",
    },
    {
      label: "Sexo",
      esperado: "H/M",
      valor: b3,
      estado: b3.length < 1 ? "pendiente" : b3Ok ? "ok" : "error",
    },
    {
      label: "Estado",
      esperado: "JC/HG",
      valor: b4,
      estado: b4.length < 2 ? "pendiente" : b4Ok ? "ok" : "error",
    },
    {
      label: "3 Conson.",
      esperado: "BCD",
      valor: b5,
      estado: b5.length < 3 ? "pendiente" : b5Ok ? "ok" : "error",
    },
    {
      label: "Homoclave",
      esperado: "01",
      valor: b6,
      estado: b6.length < 2 ? "pendiente" : b6Ok ? "ok" : "error",
    },
  ];

  const valido = len === 18 && b1Ok && b2Ok && b3Ok && b4Ok && b5Ok && b6Ok;
  return { normalizado: curp, longitud: len, faltan, valido, bloques, errores };
}
