'use client';

import { useEffect, useRef, useState } from 'react';
import { AssetManager, CanvasRenderer } from '@trs/renderer';
import { TILE_SIZE, type RuntimeUnit, type SkirmishMap } from '@trs/shared';

function toRuntimeUnits(map: SkirmishMap): RuntimeUnit[] {
  return map.units.map((unit, index) => ({
    ...unit,
    id: index + 1,
    hp: 100,
    maxHp: 100,
    level: 1,
    exp: 0,
    attackBonus: 0,
    defenceBonus: 0,
    poisonTurns: 0,
    buffTurns: 0,
    pixelX: unit.x * TILE_SIZE,
    pixelY: unit.y * TILE_SIZE,
    startX: unit.x,
    startY: unit.y,
    startPixelX: unit.x * TILE_SIZE,
    startPixelY: unit.y * TILE_SIZE,
    finished: false,
    moved: false,
    selected: false,
    moving: false,
    forcedMove: false,
    movePath: [],
    moveTargetIndex: 0,
    smoke: [],
  }));
}

export default function GameCanvas() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState('Загрузка ассетов...');

  useEffect(() => {
    let raf = 0;
    let disposed = false;

    (async () => {
      const assets = new AssetManager();
      await assets.loadAll();
      if (disposed) return;

      const map = assets.maps.get('s0');
      if (!map) {
        setStatus('Карта s0 не найдена');
        return;
      }

      const renderer = new CanvasRenderer(assets);
      const host = hostRef.current;
      if (!host) return;
      host.appendChild(renderer.canvas);
      renderer.resize();
      renderer.fitMap(map);
      renderer.clampToMap(map);

      const units = toRuntimeUnits(map);
      setStatus(`s0 «${map.name}» ${map.width}×${map.height} · юнитов: ${units.length} · M0 smoke-test`);

      const onResize = () => renderer.resize();
      window.addEventListener('resize', onResize);

      let dragging = false;
      let lastX = 0;
      let lastY = 0;
      const onPointerDown = (event: PointerEvent) => {
        dragging = true;
        lastX = event.clientX;
        lastY = event.clientY;
        renderer.canvas.setPointerCapture(event.pointerId);
      };
      const onPointerMove = (event: PointerEvent) => {
        if (!dragging) return;
        renderer.panBy(map, event.clientX - lastX, event.clientY - lastY);
        lastX = event.clientX;
        lastY = event.clientY;
      };
      const onPointerUp = (event: PointerEvent) => {
        dragging = false;
        if (renderer.canvas.hasPointerCapture(event.pointerId)) {
          renderer.canvas.releasePointerCapture(event.pointerId);
        }
      };
      const onWheel = (event: WheelEvent) => {
        event.preventDefault();
        renderer.changeZoom(map, event.deltaY < 0 ? 0.25 : -0.25);
      };
      renderer.canvas.addEventListener('pointerdown', onPointerDown);
      renderer.canvas.addEventListener('pointermove', onPointerMove);
      renderer.canvas.addEventListener('pointerup', onPointerUp);
      renderer.canvas.addEventListener('wheel', onWheel, { passive: false });

      const loop = () => {
        renderer.resize();
        renderer.renderMap(map, units, null);
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);

      return () => {
        window.removeEventListener('resize', onResize);
        renderer.canvas.removeEventListener('pointerdown', onPointerDown);
        renderer.canvas.removeEventListener('pointermove', onPointerMove);
        renderer.canvas.removeEventListener('pointerup', onPointerUp);
        renderer.canvas.removeEventListener('wheel', onWheel);
      };
    })();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <main className="gameShell">
      <div ref={hostRef} className="canvasHost" />
      <div className="m0Status">{status}</div>
    </main>
  );
}
