import { expect } from "@playwright/test";
import { Then, When } from "./table.ts";

// A PDF made here, so no book is ever in the repo: `pages` pages that each say "Invented page n". The cross-reference
// table carries real offsets, so the GM's reader takes it as it would a printed book's PDF. Objects: 1 catalog,
// 2 page tree, 3 font, then a page (4 + 2i) and its content (5 + 2i) for each page i.
function pdf(pages: number) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${pages} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (let i = 0; i < pages; i++) {
    const text = `BT /F1 36 Tf 30 400 Td (Invented page ${i + 1}) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 500] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
      `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    );
  }
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

When(
  "{string} serves the {string} book from a PDF on her/his/their tablet",
  async ({ table }, gm: string, title: string) => {
    const page = await table.open(gm, "tablet");
    await page.goto(`/c/${table.campaignId}`);
    await page.getByRole("tab", { name: "Books" }).click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: `Pick the PDF of ${title}` }).click();
    await (await chooser).setFiles({ name: "invented.pdf", mimeType: "application/pdf", buffer: pdf(20) });
    await page.getByRole("button", { name: "START SERVING" }).click();
  },
);

When("{string} goes to the player tab {string}", async ({ table }, name: string, tab: string) => {
  await table.page(name).getByRole("tab", { name: tab }).click();
});

When("{string} taps the cite {string}", async ({ table }, name: string, cite: string) => {
  await table
    .page(name)
    .getByRole("button", { name: `Open the page of ${cite}` })
    .first()
    .click();
});

// The picture is the GM's tablet's drawing, relayed: a loaded image of the page the cite names.
Then("{string} sees the picture of the page {string}", async ({ table }, name: string, cite: string) => {
  const picture = table.page(name).getByRole("img", { name: `Book page ${cite}` });
  await expect(picture).toBeVisible();
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
});

Then("{string} sees that {int} page was sent", async ({ table }, gm: string, pages: number) => {
  await expect(table.page(gm).getByRole("status").filter({ hasText: "open to the table" })).toHaveText(
    `1 book open to the table · ${pages} page sent`,
  );
});
