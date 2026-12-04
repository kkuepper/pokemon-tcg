// Vendored from tcgp-deck-qr by Kevin Gutowski (MIT, see LICENSE in this folder)
// https://github.com/KevinGutowski/tcgp-deck-qr at commit
// 102d75e45ad244099d22ea5beba7bba57ad51be2:
//   createQrMatrix, createQrSvg  from src/qr.js (the screenshot decoder, which
//                                needs jsQR, is left out; the SVG gained a
//                                `title` option for accessibility)
//   entityFromImage              from parseEntity in src/database.js
// Types in qr.d.ts.
//
// Copyright (c) 2026 Kevin Gutowski

import qrcode from "qrcode-generator";

const MODULE_COUNT = 53; // Every observed Pocket deck code is QR version 9.

export function createQrMatrix(payload) {
  const qr = qrcode(9, "H");
  qr.addData(payload, "Byte");
  qr.make();
  return Array.from({ length: qr.getModuleCount() }, (_, row) =>
    Array.from({ length: qr.getModuleCount() }, (_, column) =>
      qr.isDark(row, column),
    ),
  );
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function createQrSvg(
  payload,
  { color = "#006fc7", background = "#ffffff", margin = 4, title = null } = {},
) {
  const matrix = createQrMatrix(payload);
  const moduleCount = matrix.length;
  const side = moduleCount + margin * 2;
  const commands = [];
  for (let row = 0; row < moduleCount; row += 1) {
    for (let column = 0; column < moduleCount; column += 1) {
      if (matrix[row][column]) {
        commands.push(`M${column + margin} ${row + margin}h1v1h-1z`);
      }
    }
  }
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"${title ? ' role="img"' : ""}>`,
    title ? `<title>${escapeXml(title)}</title>` : "",
    `<path fill="${background}" d="M0 0h${side}v${side}H0z"/>`,
    `<path fill="${color}" d="${commands.join("")}"/>`,
    "</svg>",
  ].join("");
}

export const QR_MODULE_COUNT = MODULE_COUNT;

/**
 * The game's semantic entity of a card-database record, read from its asset
 * file name: cPK_10_018340_00_MIRAIDONex_RR.webp → { type: "pokemon", id: 18340 }.
 * Alternate art and rarity variants of the same playable card share it.
 */
export function entityFromImage(image) {
  const match = /^c(PK|TR)_\d+_(\d{6})_/i.exec(image ?? "");
  if (!match) return null;
  return {
    type: match[1].toUpperCase() === "PK" ? "pokemon" : "trainer",
    id: Number(match[2]),
  };
}
