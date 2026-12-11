// Minimal PDF writer for pages made of JPEG images (no text or fonts). PDF can embed JPEG data as-is
// (DCTDecode filter), so no PDF library is needed. Sizes and positions are in mm, from the top-left corner.

const PT_PER_MM = 72 / 25.4;

function pt(mm) {
  return Number((mm * PT_PER_MM).toFixed(2));
}

export default class ImagePdf {
  constructor(pageWidth, pageHeight) {
    this.pageWidth = pageWidth;
    this.pageHeight = pageHeight;
    this.images = []; // { data: Uint8Array, width, height } (pixels)
    this.pages = []; // [{ image index, x, y, width, height }] (mm)
    this.addPage();
  }

  addPage() {
    this.pages.push([]);
  }

  addJpeg(data, pixelWidth, pixelHeight, x, y, width, height) {
    this.images.push({ data, width: pixelWidth, height: pixelHeight });
    this.pages[this.pages.length - 1].push({ image: this.images.length - 1, x, y, width, height });
  }

  // Object numbers: 1 catalog, 2 page tree, then images, then a page and its content stream per page
  toBlob() {
    const parts = [];
    const offsets = [];
    let length = 0;
    const write = (part) => {
      parts.push(part);
      length += typeof part === "string" ? part.length : part.byteLength; // strings are ASCII only
    };
    const startObject = (id) => {
      offsets[id] = length;
      write(`${id} 0 obj\n`);
    };

    const imageId = (index) => 3 + index;
    const pageId = (index) => 3 + this.images.length + 2 * index;

    write("%PDF-1.4\n");
    startObject(1);
    write("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
    startObject(2);
    const kids = this.pages.map((page, index) => `${pageId(index)} 0 R`).join(" ");
    write(`<< /Type /Pages /Kids [${kids}] /Count ${this.pages.length} >>\nendobj\n`);

    this.images.forEach((image, index) => {
      startObject(imageId(index));
      write(
        `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB ` +
          `/BitsPerComponent 8 /Filter /DCTDecode /Length ${image.data.byteLength} >>\nstream\n`
      );
      write(image.data);
      write("\nendstream\nendobj\n");
    });

    this.pages.forEach((items, index) => {
      const content = items
        .map(
          (item) =>
            `q ${pt(item.width)} 0 0 ${pt(item.height)} ${pt(item.x)} ${pt(this.pageHeight - item.y - item.height)} cm ` +
            `/Im${item.image} Do Q`
        )
        .join("\n");
      const xObjects = items.map((item) => `/Im${item.image} ${imageId(item.image)} 0 R`).join(" ");

      startObject(pageId(index));
      write(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt(this.pageWidth)} ${pt(this.pageHeight)}] ` +
          `/Resources << /XObject << ${xObjects} >> >> /Contents ${pageId(index) + 1} 0 R >>\nendobj\n`
      );
      startObject(pageId(index) + 1);
      write(`<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`);
    });

    const xrefOffset = length;
    const objectCount = offsets.length;
    write(`xref\n0 ${objectCount}\n0000000000 65535 f \n`);
    for (let id = 1; id < objectCount; id += 1) {
      write(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
    }
    write(`trailer\n<< /Size ${objectCount} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

    return new Blob(parts, { type: "application/pdf" });
  }
}
