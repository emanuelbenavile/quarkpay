import { useEffect, useRef, useState, type RefObject } from "react";

/** The guide over the page. It loads after the words, and until then the drawings of each section stay. */
export function Guide({ page }: { page: RefObject<HTMLElement | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let tour: { stop(): void } | undefined, gone = false;
    void import("./scene.ts").then(async ({ start }) => {
      if (gone || !canvas.current || !page.current) return;
      tour = await start(canvas.current, page.current);
      if (gone) return tour?.stop();
      if (tour) page.current.dataset["alive"] = "";
    });
    return () => { gone = true; tour?.stop(); };
  }, [page]);
  return <canvas ref={canvas} className="guide" aria-hidden="true" />;
}

const NOISE = "▪▫◦•·+×=/\\<>01";

/** What the guide says. It arrives locked, like the answers, and opens when it comes into view. */
export function Says({ children }: { children: string }) {
  const box = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(children.length);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setOpen(children.length);
    let frame = 0, from = 0;
    const type = (now: number) => {
      from ||= now;
      const letters = Math.floor((now - from) / 22);
      setOpen(letters);
      if (letters < children.length) frame = requestAnimationFrame(type);
    };
    const watch = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      from = 0;
      if (entry!.isIntersecting) frame = requestAnimationFrame(type); else setOpen(0);
    }, { threshold: 0.6 });
    watch.observe(box.current!);
    return () => { watch.disconnect(); cancelAnimationFrame(frame); };
  }, [children]);
  const shown = [...children].map((letter, i) => (i < open || letter === " " ? letter : NOISE[(i * 7 + open) % NOISE.length])).join("");
  return <p ref={box} className="says"><span className="hidden">{children}</span><span aria-hidden="true">{shown}</span></p>;
}
