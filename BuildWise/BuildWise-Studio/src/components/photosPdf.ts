import type { HousePhoto } from '../engine/BuildWiseViewport';

interface RoomLine { name: string; length: number; width: number }

const W = 1600, H = 1000;

const toBytes = (url: string) => Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0));

/** Summary pages (areas and sizes only). Drawn on canvas so Arabic shapes correctly. */
function summaryPages(project: string, rooms: RoomLine[]): Uint8Array[] {
  const pages: Uint8Array[] = [];
  const total = rooms.reduce((s, r) => s + r.length * r.width, 0);
  const perPage = 12;
  for (let start = 0; start < rooms.length; start += perPage) {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#14100A';
    ctx.font = '700 52px sans-serif';
    ctx.fillText(project, W - 90, 110);
    ctx.font = '28px sans-serif';
    ctx.fillStyle = '#6B6F76';
    ctx.fillText(`${rooms.length} أوضة، مساحة الأوض ${total.toFixed(1)} م²`, W - 90, 165);
    ctx.fillStyle = '#C9A36A';
    ctx.fillRect(90, 195, W - 180, 4);
    rooms.slice(start, start + perPage).forEach((r, i) => {
      const y = 260 + i * 58;
      ctx.fillStyle = '#14100A';
      ctx.font = '600 30px sans-serif';
      ctx.fillText(r.name, W - 90, y);
      ctx.font = '28px sans-serif';
      ctx.fillText(`${r.length.toFixed(1)} × ${r.width.toFixed(1)} م`, W - 700, y);
      ctx.fillText(`${(r.length * r.width).toFixed(1)} م²`, W - 1150, y);
      ctx.fillStyle = '#E6E3DC';
      ctx.fillRect(90, y + 18, W - 180, 1);
    });
    pages.push(toBytes(canvas.toDataURL('image/jpeg', 0.92)));
  }
  return pages;
}

/** A minimal PDF with one full-page JPEG per page. */
function jpegPdf(images: Uint8Array[]): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (data: string | Uint8Array) => {
    const bytes = typeof data === 'string' ? enc.encode(data) : data;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, head: string, stream?: Uint8Array) => {
    offsets[id] = length;
    push(`${id} 0 obj\n${head}\n`);
    if (stream) {
      push('stream\n');
      push(stream);
      push('\nendstream\n');
    }
    push('endobj\n');
  };
  const size = (j: Uint8Array) => {
    for (let i = 2; i < j.length - 8; i += 2 + j[i + 2] * 256 + j[i + 3]) {
      if (j[i + 1] >= 0xc0 && j[i + 1] <= 0xc2) return [j[i + 7] * 256 + j[i + 8], j[i + 5] * 256 + j[i + 6]];
    }
    return [W, H];
  };
  const pw = 842;
  push('%PDF-1.4\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${images.length} /Kids [${images.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  images.forEach((image, i) => {
    const page = 3 + i * 3;
    const [iw, ih] = size(image);
    const ph = (pw * ih) / iw;
    const draw = enc.encode(`q ${pw} 0 0 ${ph} 0 0 cm /Im Do Q`);
    object(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im ${page + 2} 0 R >> >> /Contents ${page + 1} 0 R >>`);
    object(page + 1, `<< /Length ${draw.length} >>`, draw);
    object(page + 2, `<< /Type /XObject /Subtype /Image /Width ${iw} /Height ${ih} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>`, image);
  });
  const xref = length;
  push(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let id = 1; id < offsets.length; id++) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}

export function photosPdf(project: string, rooms: RoomLine[], photos: HousePhoto[]): Blob {
  const pages = (list: HousePhoto[]) => list.map((p) => toBytes(p.url));
  // plan sheets first, like the cover of the report
  return jpegPdf([...pages(photos.filter((p) => p.plan)), ...summaryPages(project, rooms), ...pages(photos.filter((p) => !p.plan))]);
}
