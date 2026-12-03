export type ComandaTicketMod = {
  tipo?: string;
  nombre?: string;
  cantidad?: number;
};

export type ComandaTicketItem = {
  producto?: string;
  cantidad?: number;
  notas?: string | null;
  modificadores?: ComandaTicketMod[] | null;
};

export type ComandaTicketData = {
  origen: string;
  hora: string;
  estacion?: string;
  items: ComandaTicketItem[];
};

function esc(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderMods(mods: ComandaTicketMod[] | null | undefined): string {
  if (!Array.isArray(mods) || mods.length === 0) return "";
  return `<ul class="mods">${mods
    .map((m) => {
      const nombre = esc(m.nombre ?? "Opción");
      const qty = (m.cantidad ?? 1) > 1 ? ` ×${m.cantidad}` : "";
      return `<li>· ${nombre}${qty}</li>`;
    })
    .join("")}</ul>`;
}

/** HTML autocontenido para impresión térmica de comanda de cocina (80 mm). */
export function buildComandaTicketHtml(ticket: ComandaTicketData): string {
  const itemsHtml = ticket.items
    .map((item) => {
      const nombre = esc(item.producto ?? "Producto");
      const cant = item.cantidad ?? 1;
      const notas =
        item.notas && (!item.modificadores || item.modificadores.length === 0)
          ? `<div class="notas">${esc(item.notas)}</div>`
          : item.notas
            ? `<div class="notas">${esc(item.notas)}</div>`
            : "";
      return `<li class="item">
        <div class="linea"><strong>${cant}x ${nombre}</strong></div>
        ${renderMods(item.modificadores)}
        ${notas}
      </li>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Comanda cocina</title>
  <style>
    @page { margin: 2mm 0; size: 80mm auto; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: Arial, Helvetica, sans-serif;
      color: #000;
      background: #fff;
    }
    .ticket {
      width: 72mm;
      max-width: 100%;
      margin: 0 auto;
      padding: 2mm 3mm;
      font-size: 13px;
      line-height: 1.35;
    }
    .titulo {
      text-align: center;
      font-size: 16px;
      font-weight: 700;
      margin: 0 0 2px;
      text-transform: uppercase;
    }
    .origen {
      text-align: center;
      font-size: 18px;
      font-weight: 700;
      margin: 4px 0 2px;
    }
    .meta {
      text-align: center;
      font-size: 12px;
      margin: 0 0 8px;
    }
    .sep {
      border: none;
      border-top: 1px dashed #000;
      margin: 6px 0;
    }
    ul.items {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .item {
      margin: 0 0 8px;
      padding-bottom: 6px;
      border-bottom: 1px dotted #000;
    }
    .item:last-child {
      border-bottom: none;
      margin-bottom: 0;
      padding-bottom: 0;
    }
    .linea { font-size: 14px; }
    .mods {
      list-style: none;
      margin: 3px 0 0;
      padding: 0 0 0 4px;
      font-size: 12px;
    }
    .notas {
      margin-top: 2px;
      font-size: 12px;
      font-style: italic;
    }
    .pie {
      text-align: center;
      font-size: 11px;
      margin-top: 8px;
    }
  </style>
</head>
<body>
  <article class="ticket">
    <p class="titulo">Comanda cocina</p>
    <p class="origen">${esc(ticket.origen)}</p>
    <p class="meta">${esc(ticket.hora)}${ticket.estacion ? ` · ${esc(ticket.estacion)}` : ""}</p>
    <hr class="sep" />
    <ul class="items">${itemsHtml}</ul>
    <hr class="sep" />
    <p class="pie">${ticket.items.length} ${ticket.items.length === 1 ? "producto" : "productos"}</p>
  </article>
</body>
</html>`;
}
