import ImagePdf from "./imagePdf";

function readBlob(blob) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.readAsArrayBuffer(blob);
  });
}

function toLatin1(bytes) {
  return Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
}

describe("ImagePdf", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

  it("writes A4 pages with images and a valid cross-reference table", async () => {
    const pdf = new ImagePdf(210, 297);
    pdf.addJpeg(jpeg, 100, 50, 10, 10, 190, 95);
    pdf.addPage();
    pdf.addJpeg(jpeg, 100, 50, 10, 10, 190, 95);
    const text = toLatin1(await readBlob(pdf.toBlob()));

    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    expect(text).toContain("/Count 2");
    expect(text).toContain("/MediaBox [0 0 595.28 841.89]");
    expect(text.match(/\/Filter \/DCTDecode/g)).toHaveLength(2);

    // every xref offset must point at the start of its object
    const xrefStart = Number(text.match(/startxref\n(\d+)/)[1]);
    expect(text.slice(xrefStart, xrefStart + 4)).toBe("xref");
    const entries = text.slice(xrefStart).split("\n").slice(3);
    const objectCount = Number(text.match(/\/Size (\d+)/)[1]);
    for (let id = 1; id < objectCount; id += 1) {
      const offset = Number(entries[id - 1].slice(0, 10));
      expect(text.slice(offset, offset + `${id} 0 obj`.length)).toBe(`${id} 0 obj`);
    }
  });

  it("places images from the top-left corner in mm", async () => {
    const pdf = new ImagePdf(210, 297);
    pdf.addJpeg(jpeg, 100, 50, 10, 20, 100, 50);
    const text = toLatin1(await readBlob(pdf.toBlob()));
    // x = 10mm, y = (297 - 20 - 50)mm from the bottom, in points
    expect(text).toContain("q 283.46 0 0 141.73 28.35 643.46 cm /Im0 Do Q");
  });
});
