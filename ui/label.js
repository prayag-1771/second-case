// Picks the bottle: a real 3D one, or a drawing on computers without a graphics card.
/** True when the browser has a real graphics card to draw with. */
function canDraw() {
  const gl = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return Boolean(gl);
}

class DrawnBottle {
  constructor(holder) {
    holder.innerHTML = `<svg viewBox="0 0 200 372" aria-hidden="true">
      <ellipse cx="106" cy="362" rx="84" ry="9" fill="#0c2e26" opacity=".32"/>
      <path d="M66 74h68v22c0 10 40 20 40 52v196q0 18-18 18H44q-18 0-18-18V148c0-32 40-42 40-52z" fill="#6b2c08"/>
      <path d="M66 74h68v22c0 10 40 20 40 52v18H26v-18c0-32 40-42 40-52z" fill="#8f4210"/>
      <path d="M154 122q20 10 20 34v188q0 18-18 18h-14q12-4 12-22z" fill="#3e1602"/>
      <path d="M37 150c1-16 12-24 22-31v232q-22 2-22-14z" fill="#d98a4a" opacity=".55"/>
      <rect x="56" y="10" width="88" height="58" rx="5" fill="#f6f7f5"/><rect x="58" y="70" width="84" height="8" rx="2" fill="#dfe5e1"/>
      <path d="M126 10h13q5 0 5 5v48q0 5-5 5h-13z" fill="#cbd4cf"/><path d="M68 14v50M80 14v50M92 14v50M104 14v50M116 14v50" stroke="#dde3df" stroke-width="3"/>
      <rect x="26" y="184" width="148" height="134" fill="#fbfcf9"/><path d="M26 184h148v8H26zM26 310h148v8H26z" fill="#14493c"/><rect x="154" y="192" width="20" height="118" fill="#dce3de"/>
      <g font-family="Archivo, sans-serif" text-anchor="middle"><text class="big" x="96" y="240"/><text class="small" x="96" y="262" font-size="13" fill="#40625a"/>
      <rect class="mark" x="40" y="272" width="112" height="25" fill="#ffe07d"/><text class="batch" x="96" y="290" font-size="15" font-weight="700" fill="#12332b"/></g>
      <g class="hold" transform="rotate(-4 98 320)"><rect x="18" y="300" width="160" height="38" fill="#d8222c"/><rect x="22" y="304" width="152" height="30" fill="none" stroke="#fff" stroke-width="2"/><text x="98" y="325" font-size="18" font-weight="800" fill="#fff" text-anchor="middle" font-family="Archivo, sans-serif">HOLD THE SALE</text></g></svg>`;
    this.part = (name) => holder.querySelector(`.${name}`);
    this.show({});
  }

  show({ medicine = "", batch = "", hold = false }) {
    const big = this.part("big");
    big.textContent = medicine || "?";
    big.setAttribute("font-size", medicine ? String(Math.min(33, 200 / medicine.length)) : "62");
    big.setAttribute("font-weight", "800");
    big.setAttribute("fill", medicine ? "#12332b" : "#d8222c");
    big.setAttribute("y", medicine ? "234" : "252");
    this.part("small").textContent = medicine ? "cough syrup, 60 ml" : "";
    this.part("batch").textContent = medicine ? (batch ? `Batch ${batch}` : "Batch not known") : "not known yet";
    this.part("mark").setAttribute("visibility", medicine ? "visible" : "hidden");
    this.part("hold").setAttribute("visibility", hold ? "visible" : "hidden");
  }

  glow() {}
}

export async function openBottle(holder, options) {
  if (canDraw()) {
    try {
      const { Bottle } = await import("./bottle.js");
      return new Bottle(holder, options);
    } catch (error) {
      console.warn("The 3D bottle could not start, so a drawing is shown.", error);
      holder.replaceChildren();
    }
  }
  document.documentElement.classList.add("plain-picture");
  return new DrawnBottle(holder);
}
