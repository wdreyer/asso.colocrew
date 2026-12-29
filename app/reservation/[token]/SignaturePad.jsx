"use client";

import { useEffect, useRef } from "react";

const INK = "#1a1f6e";

/** Signature au doigt ou à la souris ; `value` est une image PNG (data URL) sur fond transparent. */
export default function SignaturePad({ label, value, onChange, id }) {
  const canvasRef = useRef(null);
  const drawing = useRef(null);
  const drawn = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ratio = window.devicePixelRatio || 1;
    const { width, height } = canvas.getBoundingClientRect();
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const context = canvas.getContext("2d");
    context.scale(ratio, ratio);
    context.lineCap = "round";
    context.lineJoin = "round";
    context.lineWidth = 2.4;
    context.strokeStyle = INK;
    drawn.current = false;
    if (value) {
      const picture = new Image();
      picture.onload = () => { context.drawImage(picture, 0, 0, width, height); drawn.current = true; };
      picture.src = value;
    }
    // Le dessin initial ne dépend que de la valeur au montage : les traits suivants sont déjà sur le canevas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const point = (event) => {
    const box = canvasRef.current.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  const start = (event) => {
    event.preventDefault();
    canvasRef.current.setPointerCapture(event.pointerId);
    drawing.current = point(event);
    const context = canvasRef.current.getContext("2d");
    context.beginPath();
    context.arc(drawing.current.x, drawing.current.y, 1.1, 0, Math.PI * 2);
    context.fillStyle = INK;
    context.fill();
  };

  const move = (event) => {
    if (!drawing.current) return;
    const next = point(event);
    const context = canvasRef.current.getContext("2d");
    context.beginPath();
    context.moveTo(drawing.current.x, drawing.current.y);
    context.lineTo(next.x, next.y);
    context.stroke();
    drawing.current = next;
    drawn.current = true;
  };

  const end = () => {
    if (!drawing.current) return;
    drawing.current = null;
    drawn.current = true;
    onChange(canvasRef.current.toDataURL("image/png"));
  };

  const clear = () => {
    const canvas = canvasRef.current;
    canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
    drawn.current = false;
    onChange("");
  };

  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <span id={id + "-label"} className="text-sm font-bold text-[#24173D]">{label}</span>
        {value && <button type="button" onClick={clear} className="text-xs font-bold text-[#9c2a59] underline">Effacer</button>}
      </div>
      <canvas ref={canvasRef} role="img" aria-labelledby={id + "-label"} aria-describedby={id + "-help"}
        className="block h-36 w-full touch-none rounded-xl border-2 border-dashed border-[#d9cbe6] bg-white"
        onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onPointerLeave={end} />
      <p id={id + "-help"} className="mt-1 text-xs text-[#6b5c7b]">{value ? "Signature enregistrée." : "Signez dans le cadre avec le doigt ou la souris."}</p>
    </div>
  );
}
