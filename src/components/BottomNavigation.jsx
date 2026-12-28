import React, { useCallback, useLayoutEffect, useRef } from 'react';
import { ReactComponent as Home } from '../assets/navigation/home.svg';
import { ReactComponent as PlayCircle } from '../assets/navigation/video.svg';
import { ReactComponent as MessageCircle } from '../assets/trengdi-icons/chat-bubble.svg';
import { UserRound as User } from 'lucide-react';
import './BottomNavigation.css';

const tabs = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'video', label: 'Video', Icon: PlayCircle },
  { id: 'chat', label: 'Chat', Icon: MessageCircle },
  { id: 'profile', label: 'Profil', Icon: User }
];
const REST_Y = 14;
const BALL_RADIUS = 20;
const NOTCH = 38;
const DOCK_HEIGHT = 64;
const NOTCH_HALF_WIDTH = 44;
const getDockInset = w => {
  const corner = Math.min(20, w / 14);
  return Math.min(w / 6, Math.max(0, (corner + NOTCH_HALF_WIDTH - w / 8) / .75) + 4);
};
const clamp = value => Math.max(0, Math.min(1, value));
const mix = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * (3 - 2 * t);

export default function BottomNavigation({ activeTab, onChange, dark = false }) {
  const index = tabs.findIndex(tab => tab.id === activeTab);
  const nav = useRef(null);
  const shape = useRef(null);
  const svg = useRef(null);
  const ball = useRef(null);
  const buttons = useRef([]);
  const whiteIcons = useRef([]);
  const width = useRef(320);
  const frame = useRef(0);
  const motion = useRef({
    slot: Math.max(0, index) + .5, y: REST_Y, depth: index < 0 ? 0 : NOTCH,
    sx: 1, sy: 1, alpha: index < 0 ? 0 : 1
  });

  const paint = useCallback(() => {
    const s = motion.current;
    const w = width.current;
    const inset = getDockInset(w);
    const x = Math.max(0, Math.min(w, inset + (w - 2 * inset) * s.slot / 4));
    const r = Math.min(20, w / 14);
    const left = Math.max(r, x - NOTCH_HALF_WIDTH);
    const right = Math.min(w - r, x + NOTCH_HALF_WIDTH);
    const d = Math.max(0, s.depth);
    const path = 'M ' + r + ' 0 H ' + left
      + ' C ' + mix(left, x, .48) + ' 0 ' + mix(left, x, .54) + ' ' + d + ' ' + x + ' ' + d
      + ' C ' + mix(x, right, .46) + ' ' + d + ' ' + mix(x, right, .52) + ' 0 ' + right + ' 0'
      + ' H ' + (w - r) + ' Q ' + w + ' 0 ' + w + ' ' + r
      + ' V ' + (DOCK_HEIGHT - r) + ' Q ' + w + ' ' + DOCK_HEIGHT + ' ' + (w - r) + ' ' + DOCK_HEIGHT
      + ' H ' + r + ' Q 0 ' + DOCK_HEIGHT + ' 0 ' + (DOCK_HEIGHT - r) + ' V ' + r + ' Q 0 0 ' + r + ' 0 Z';
    svg.current?.setAttribute('viewBox', '0 0 ' + w + ' ' + DOCK_HEIGHT);
    shape.current?.setAttribute('d', path);
    buttons.current.forEach((button, i) => {
      const icon = button?.firstElementChild;
      if (!icon) return;
      const near = clamp(1 - Math.abs(s.slot - (i + .5)) / .48);
      const landed = clamp(1 - Math.abs(s.y - REST_Y) / 12);
      const blend = near * landed * s.alpha;
      icon.style.opacity = String(1 - blend);
      if (whiteIcons.current[i]) whiteIcons.current[i].style.opacity = String(blend);
    });
    if (ball.current) {
      ball.current.style.transform = 'translate3d(' + (x - BALL_RADIUS) + 'px,' + (s.y - BALL_RADIUS) + 'px,0) scale(' + s.sx + ',' + s.sy + ')';
      ball.current.style.opacity = String(s.alpha);
    }
  }, []);

  useLayoutEffect(() => {
    const resize = () => {
      const measured = nav.current?.getBoundingClientRect().width;
      if (measured > 0) {
        width.current = measured;
        nav.current.style.setProperty("--dock-inset", getDockInset(measured) + "px");
        paint();
      }
    };
    resize();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (nav.current) observer?.observe(nav.current);
    window.addEventListener('resize', resize);
    return () => { observer?.disconnect(); window.removeEventListener('resize', resize); cancelAnimationFrame(frame.current); };
  }, [paint]);

  useLayoutEffect(() => {
    cancelAnimationFrame(frame.current);
    const from = { ...motion.current };
    const target = Math.max(0, index) + .5;
    const visible = index >= 0 ? 1 : 0;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || (Math.abs(from.slot - target) < .001 && from.alpha === visible)) {
      motion.current = { slot: target, y: REST_Y, depth: visible * NOTCH, sx: 1, sy: 1, alpha: visible };
      paint();
      return;
    }
    let start;
    const animate = time => {
      if (start === undefined) start = time;
      const elapsed = time - start;
      if (!visible || from.alpha < .01) {
        const t = ease(clamp(elapsed / 180));
        motion.current = { slot: target, y: REST_Y, depth: visible * NOTCH * t, sx: 1, sy: 1, alpha: mix(from.alpha, visible, t) };
        paint();
        if (t < 1) frame.current = requestAnimationFrame(animate);
        return;
      }
      const flight = clamp(elapsed / 480);
      if (flight < 1) {
        const t = ease(flight);
        const arc = Math.sin(Math.PI * flight);
        const distance = Math.abs(target - from.slot);
        motion.current = {
          slot: mix(from.slot, target, t),
          y: mix(from.y, REST_Y, t) - arc * Math.min(78, 48 + distance * 8),
          depth: NOTCH * (1 - arc),
          sx: mix(from.sx, 1, t), sy: mix(from.sy, 1, t), alpha: 1
        };
      } else {
        const t = clamp((elapsed - 480) / 260);
        const impact = Math.sin(t * Math.PI * 2.2) * Math.exp(-t * 4);
        motion.current = { slot: target, y: REST_Y + 2 * impact, depth: NOTCH - 2 * impact,
          sx: 1 + .34 * impact, sy: 1 - .34 * impact, alpha: 1 };
        if (t === 1) motion.current = { slot: target, y: REST_Y, depth: NOTCH, sx: 1, sy: 1, alpha: 1 };
        paint();
        if (t === 1) return;
      }
      paint();
      frame.current = requestAnimationFrame(animate);
    };
    frame.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame.current);
  }, [index, paint]);

  const handleKeyDown = (event, i) => {
    let next;
    if (event.key === 'ArrowRight') next = (i + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (i + tabs.length - 1) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    buttons.current[next]?.focus();
    onChange(tabs[next].id);
  };
  return (
    <nav ref={nav} className={'trengdi-bottom-nav' + (dark ? ' trengdi-bottom-nav--dark' : '')} aria-label="Navigasi utama">
      <svg ref={svg} className="trengdi-dock-shape" aria-hidden="true" preserveAspectRatio="none">
        <path ref={shape} />
      </svg>
      <div ref={ball} className="trengdi-dock-ball" aria-hidden="true">
        {tabs.map(({ id, Icon }, i) => (
          <span key={id} className="trengdi-dock-white-icon" ref={el => { whiteIcons.current[i] = el; }}>
            <Icon size={23} aria-hidden="true" focusable="false" />
          </span>
        ))}
      </div>
      <div className="trengdi-dock-grid">
        {tabs.map(({ id, label, Icon }, i) => (
          <button key={id} type="button" ref={el => { buttons.current[i] = el; }}
            className="trengdi-dock-button" aria-current={index === i ? 'page' : undefined}
            onClick={() => onChange(id)} onKeyDown={event => handleKeyDown(event, i)}>
            <span className="trengdi-dock-icon"><Icon size={23} aria-hidden="true" focusable="false" /></span>
            <span className="trengdi-dock-label">{label}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}
