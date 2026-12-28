import React, { useEffect, useRef } from 'react';
import lottie from 'lottie-web/build/player/lottie_light';
import animationData from '../assets/loading.json';

export default function LoadingIndicator({ size = 24, className = '', style, ...props }) {
  const container = useRef(null);
  useEffect(() => {
    if (!container.current) return undefined;
    const animation = lottie.loadAnimation({
      container: container.current,
      renderer: 'svg',
      loop: true,
      autoplay: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      animationData: JSON.parse(JSON.stringify(animationData)),
      rendererSettings: { preserveAspectRatio: 'xMidYMid meet' }
    });
    return () => animation.destroy();
  }, []);
  return (
    <span
      {...props}
      aria-hidden="true"
      className={className.replace(/\banimate-spin\b/g, '').trim()}
      style={{ display: 'inline-block', width: size, height: size, flexShrink: 0, ...style }}
      ref={container}
    />
  );
}
