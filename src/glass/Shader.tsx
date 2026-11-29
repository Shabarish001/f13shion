// The brand ground: the "Waves" flow shader (21st.dev Shader Builder) behind every Glass screen.
// Plain WebGL1, one fullscreen triangle, no libraries. Colours (low → high) #1A1423 #B75D69 #EACDC2 #FFF5EB, blended
// in OKLab; speed 30, zoom 41, intensity 49, warp 1, contrast 53, brightness 57, saturation 100, hue 130°,
// vignette 0, grain 100; cursor off. The RAF loop pauses while the tab is hidden or on /studio; with reduced motion
// it draws one still frame. Without WebGL, or on software WebGL, the calm CSS gradient under the canvas shows instead.
import { useEffect, useRef } from "react";
import FRAG from "./waves.frag?raw";

const VERT = "attribute vec2 a;void main(){gl_Position=vec4(a,0.0,1.0);}";
const COLORS = [0.102, 0.078, 0.137, 0.718, 0.365, 0.412, 0.918, 0.804, 0.761, 1.0, 0.961, 0.922];

export function ShaderBg({ paused = false }: { paused?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const syncRef = useRef<(() => void) | null>(null);

  useEffect(() => { syncRef.current?.(); }, [paused]);

  useEffect(() => {
    const canvas = ref.current;
    const gl = canvas?.getContext("webgl", { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: "low-power" });
    // No GPU: the motion CSS also drops the panels' backdrop blur (composited on the CPU every animated frame, it
    // held every animation to ~15 fps; over the still gradient it looks the same). docs/design/motion.md
    const soft = () => { document.documentElement.dataset.softGl = "1"; };
    if (!canvas || !gl) { if (canvas) canvas.style.display = "none"; soft(); return; }
    // Software WebGL (no GPU: CI, remote desktops) would pay for every pixel on the CPU and the grainy waves read as
    // noise there: hide the canvas and let the calm CSS gradient under it show.
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    if (/swiftshader|llvmpipe|software/i.test(dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : "")) { canvas.style.display = "none"; soft(); return; }
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.warn("[shader]", gl.getShaderInfoLog(s));
        gl.deleteShader(s);
        return null;
      }
      return s;
    };
    const vs = sh(gl.VERTEX_SHADER, VERT);
    const fs = sh(gl.FRAGMENT_SHADER, FRAG);
    const prog = vs && fs ? gl.createProgram() : null;
    if (!vs || !fs || !prog) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      canvas.style.display = "none";
      return;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn("[shader]", gl.getProgramInfoLog(prog));
      gl.deleteProgram(prog);
      canvas.style.display = "none";
      return;
    }
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = (n: string) => gl.getUniformLocation(prog, n);
    const colors = new Float32Array(24); colors.set(COLORS);
    gl.uniform3fv(u("u_colors"), colors);
    gl.uniform4f(u("u_shape"), 1.32, 0.49, 0.84, 0.01);
    gl.uniform4f(u("u_surface"), 1.73, 1.08, 0.07, 2.0);
    gl.uniform4f(u("u_finish"), 2.27, 0.0, 0.04, 0.35);
    gl.uniform4f(u("u_transform"), 4984.0, 3.37, 0.4, 1.0);
    gl.uniform4f(u("u_space"), -0.13, 0.05, 0, 0);
    gl.uniform4f(u("u_cursor"), 0, 3.0, 0.54, 0.56);   // cursor off
    const scene = u("u_scene");

    const frameMs = 1000 / 30;   // the waves are slow (speed 30/100): 30 fps looks the same as 60
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
    };
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const t0 = performance.now();
    let raf = 0;
    let lost = false;
    const isStatic = () => mq.matches || pausedRef.current;
    const draw = () => {
      if (lost) return;
      resize();
      gl.uniform4f(scene, canvas.width, canvas.height, ((performance.now() - t0) / 1000) * -0.67, 4.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    let last = 0;
    const loop = (now: number) => {
      if (lost || isStatic() || document.hidden) { raf = 0; return; }
      if (now - last >= frameMs - 2) { last = now; draw(); }
      raf = requestAnimationFrame(loop);
    };
    const start = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      if (lost || document.hidden) return;
      if (isStatic()) draw();
      else raf = requestAnimationFrame(loop);
    };
    syncRef.current = start;
    const onVis = () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else start(); };
    const onMotion = () => start();
    const onLost = (e: Event) => {
      e.preventDefault();
      lost = true;
      cancelAnimationFrame(raf);
      raf = 0;
      canvas.style.display = "none";
    };
    const ro = new ResizeObserver(() => { if (isStatic() || document.hidden) draw(); });
    ro.observe(canvas);
    document.addEventListener("visibilitychange", onVis);
    mq.addEventListener("change", onMotion);
    canvas.addEventListener("webglcontextlost", onLost);
    start();
    return () => {
      syncRef.current = null;
      cancelAnimationFrame(raf); ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      mq.removeEventListener("change", onMotion);
      canvas.removeEventListener("webglcontextlost", onLost);
      gl.deleteBuffer(buf); gl.deleteProgram(prog);   // no loseContext: React may mount again on the same canvas
    };
  }, []);
  return <canvas ref={ref} className="gl-shader" aria-hidden="true" />;
}
