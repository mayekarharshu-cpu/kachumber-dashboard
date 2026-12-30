"use client";

import { useState } from "react";

type Upload = { file: File; url: string };
type Format = "square" | "portrait" | "story";
type Layout = "Product hero" | "Split editorial" | "Sale spotlight";

const FORMATS: Record<Format, { label: string; width: number; height: number }> = {
  square: { label: "Square · 1:1", width: 1080, height: 1080 },
  portrait: { label: "Portrait · 4:5", width: 1080, height: 1350 },
  story: { label: "Story · 9:16", width: 1080, height: 1920 },
};

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function imageFrom(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("That image could not be opened."));
    image.src = url;
  });
}

async function colorFromReferences(refs: Upload[]) {
  if (!refs.length) return "#d9c8b3";
  const image = await imageFrom(refs[0].url);
  const sample = document.createElement("canvas");
  sample.width = 32;
  sample.height = 32;
  const ctx = sample.getContext("2d", { willReadFrequently: true });
  if (!ctx) return "#d9c8b3";
  ctx.drawImage(image, 0, 0, 32, 32);
  const pixels = ctx.getImageData(0, 0, 32, 32).data;
  const bins = new Map<string, { count: number; r: number; g: number; b: number }>();
  for (let i = 0; i < pixels.length; i += 16) {
    const r = Math.round(pixels[i] / 32) * 32;
    const g = Math.round(pixels[i + 1] / 32) * 32;
    const b = Math.round(pixels[i + 2] / 32) * 32;
    const key = `${r},${g},${b}`;
    const item = bins.get(key) ?? { count: 0, r, g, b };
    item.count += 1;
    bins.set(key, item);
  }
  const swatches = [...bins.values()].sort((a, b) => b.count - a.count);
  const picked = swatches.find((c) => {
    const brightness = (c.r * 299 + c.g * 587 + c.b * 114) / 1000;
    return brightness > 75 && brightness < 238;
  }) ?? swatches[0];
  return picked ? `rgb(${picked.r}, ${picked.g}, ${picked.b})` : "#d9c8b3";
}

function drawWrapped(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, width: number, lineHeight: number, maxLines = 3) {
  const lines = fitText(ctx, value, width).slice(0, maxLines);
  lines.forEach((line, index) => ctx.fillText(line, x, y + index * lineHeight));
  return y + lines.length * lineHeight;
}

async function makeCreative({
  product, references, format, layout, headline, detail, price, cta,
}: {
  product: Upload; references: Upload[]; format: Format; layout: Layout;
  headline: string; detail: string; price: string; cta: string;
}) {
  const { width, height } = FORMATS[format];
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser could not create the ad canvas.");

  const accent = await colorFromReferences(references);
  const dark = layout === "Sale spotlight";
  const ink = dark ? "#ffffff" : "#171612";
  const muted = dark ? "rgba(255,255,255,.72)" : "rgba(23,22,18,.65)";
  ctx.fillStyle = dark ? "#171612" : "#f4f0e9";
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = accent;
  if (layout === "Split editorial") {
    ctx.fillRect(width * 0.57, 0, width * 0.43, height);
  } else {
    ctx.globalAlpha = dark ? 0.62 : 0.28;
    ctx.beginPath();
    ctx.arc(width * 0.83, height * 0.16, width * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  const margin = width * 0.085;
  ctx.fillStyle = ink;
  ctx.font = `800 ${width * 0.032}px Arial, sans-serif`;
  ctx.letterSpacing = "0.16em";
  ctx.fillText("KACHUMBER", margin, height * 0.09);
  ctx.letterSpacing = "0px";

  const image = await imageFrom(product.url);
  const imageBox = layout === "Split editorial"
    ? { x: width * 0.49, y: height * 0.19, w: width * 0.44, h: height * 0.58 }
    : { x: width * 0.36, y: height * 0.20, w: width * 0.54, h: height * 0.51 };
  const scale = Math.min(imageBox.w / image.width, imageBox.h / image.height);
  const drawW = image.width * scale;
  const drawH = image.height * scale;
  const drawX = imageBox.x + (imageBox.w - drawW) / 2;
  const drawY = imageBox.y + (imageBox.h - drawH) / 2;
  ctx.save();
  ctx.shadowColor = dark ? "rgba(0,0,0,.35)" : "rgba(30,22,12,.12)";
  ctx.shadowBlur = width * 0.025;
  ctx.shadowOffsetY = width * 0.012;
  ctx.drawImage(image, drawX, drawY, drawW, drawH);
  ctx.restore();

  const textX = margin;
  const textWidth = layout === "Split editorial" ? width * 0.44 : width * 0.74;
  const textY = layout === "Split editorial" ? height * 0.34 : height * 0.77;
  ctx.fillStyle = ink;
  ctx.font = `800 ${width * 0.064}px Arial, sans-serif`;
  let nextY = drawWrapped(ctx, headline || "Made to be worn.", textX, textY, textWidth, width * 0.075, 3);
  if (detail) {
    ctx.fillStyle = muted;
    ctx.font = `400 ${width * 0.026}px Arial, sans-serif`;
    nextY += width * 0.01;
    nextY = drawWrapped(ctx, detail, textX, nextY, textWidth, width * 0.036, 3);
  }
  if (price) {
    ctx.fillStyle = ink;
    ctx.font = `800 ${width * 0.04}px Arial, sans-serif`;
    ctx.fillText(price, textX, nextY + width * 0.055);
  }

  const buttonY = height * 0.91;
  const buttonText = (cta || "SHOP NOW").toUpperCase();
  ctx.font = `700 ${width * 0.026}px Arial, sans-serif`;
  const buttonWidth = Math.max(width * 0.24, ctx.measureText(buttonText).width + width * 0.08);
  ctx.fillStyle = dark ? accent : "#171612";
  ctx.beginPath();
  ctx.roundRect(margin, buttonY - width * 0.055, buttonWidth, width * 0.078, width * 0.014);
  ctx.fill();
  ctx.fillStyle = dark ? "#171612" : "#ffffff";
  ctx.textAlign = "center";
  ctx.fillText(buttonText, margin + buttonWidth / 2, buttonY);
  ctx.textAlign = "left";

  return await new Promise<string>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) return reject(new Error("Could not export the ad image."));
      resolve(URL.createObjectURL(blob));
    }, "image/png");
  });
}

export default function AdCreativeMaker() {
  const [product, setProduct] = useState<Upload | null>(null);
  const [references, setReferences] = useState<Upload[]>([]);
  const [format, setFormat] = useState<Format>("square");
  const [layout, setLayout] = useState<Layout>("Product hero");
  const [headline, setHeadline] = useState("");
  const [detail, setDetail] = useState("");
  const [price, setPrice] = useState("");
  const [cta, setCta] = useState("Shop now");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function upload(file: File | undefined, setter: (value: Upload | null) => void) {
    if (!file) return;
    setter({ file, url: URL.createObjectURL(file) });
    setResult("");
  }

  async function generate() {
    if (!product) {
      setError("Add a product photo first.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const url = await makeCreative({ product, references, format, layout, headline, detail, price, cta });
      setResult(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not make this ad.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="adMaker">
    <section className="adIntro">
      <div>
        <span className="adEyebrow">CREATIVE WORKSHOP · IMAGE ADS</span>
        <h2>Make it<br />scroll-stopping.</h2>
        <p>Build a ready-to-post product ad from your photo, copy and visual references.</p>
      </div>
      <div className="adMark" aria-hidden="true">A<br />D</div>
    </section>

    <div className="adBuilder">
      <section className="adForm">
        <div className="adStep"><span>01</span><h3>Start with your images</h3></div>
        <label className="adUpload">
          <span className="adUploadTitle">Product photo <b>Required</b></span>
          <span className="adUploadHint">Use a clear product image. PNG or JPG.</span>
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => upload(e.target.files?.[0], setProduct)} />
          {product && <span className="adFileName">{product.file.name}</span>}
        </label>
        <label className="adUpload">
          <span className="adUploadTitle">Reference images <b>Optional</b></span>
          <span className="adUploadHint">The first reference supplies the accent color for this draft.</span>
          <input type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={(e) => {
            const files = Array.from(e.target.files ?? []).slice(0, 4);
            setReferences(files.map((file) => ({ file, url: URL.createObjectURL(file) })));
            setResult("");
          }} />
          {references.length > 0 && <span className="adFileName">{references.map((r) => r.file.name).join(" · ")}</span>}
        </label>

        <div className="adStep"><span>02</span><h3>Shape the message</h3></div>
        <label className="adField"><span>Headline</span><input maxLength={60} value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder="Your headline goes here" /></label>
        <label className="adField"><span>Supporting line</span><input maxLength={100} value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="A short product detail" /></label>
        <div className="adFieldRow">
          <label className="adField"><span>Price (optional)</span><input maxLength={24} value={price} onChange={(e) => setPrice(e.target.value)} placeholder="₹1,499" /></label>
          <label className="adField"><span>Button text</span><input maxLength={20} value={cta} onChange={(e) => setCta(e.target.value)} placeholder="Shop now" /></label>
        </div>

        <div className="adStep"><span>03</span><h3>Choose a layout</h3></div>
        <label className="adField"><span>Ad layout</span><select value={layout} onChange={(e) => setLayout(e.target.value as Layout)}>
          <option>Product hero</option><option>Split editorial</option><option>Sale spotlight</option>
        </select></label>
        <label className="adField"><span>Format</span><select value={format} onChange={(e) => setFormat(e.target.value as Format)}>
          {Object.entries(FORMATS).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}
        </select></label>

        {error && <p className="adError" role="alert">{error}</p>}
        <button className="adGenerate" type="button" disabled={busy} onClick={generate}>{busy ? "Making your ad…" : "Make image ad"} <span aria-hidden="true">↗</span></button>
        <p className="adPrivacy">Your images stay in this browser. This draft composes a PNG locally; it does not call an image-generation service.</p>
      </section>

      <section className="adPreview">
        <div className="adPreviewHead"><div><span className="adEyebrow">LIVE PREVIEW</span><h3>{result ? "Your ad is ready" : "Your canvas"}</h3></div>
          {result && <a className="adDownload" href={result} download="kachumber-ad.png">Download PNG ↓</a>}
        </div>
        {result ? <img className={`adResult ${format}`} src={result} alt="Generated Kachumber image ad" /> : <div className={`adCanvas ${format}`}>
          {product ? <img src={product.url} alt="Product preview" /> : <div className="adPlaceholder"><span>✳</span><b>PRODUCT<br />PHOTO</b><small>Your ad preview appears here</small></div>}
          <div className="adCanvasCopy"><b>{headline || "Made to be worn."}</b>{detail && <span>{detail}</span>}{price && <strong>{price}</strong>}</div>
          <span className="adCanvasBrand">KACHUMBER®</span>
        </div>}
        <div className="adNotes"><span className="adNoteDot" />{references.length ? "Reference color sampled from your first upload." : "Upload a reference image to bring its palette into the ad."}</div>
      </section>
    </div>
  </div>;
}
