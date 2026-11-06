import React, { useEffect, useState } from 'react';
import { usePerspective } from '../context/PerspectiveContext';

const PerspectiveTransition: React.FC = () => {
    const { perspective } = usePerspective();
    const [isAnimating, setIsAnimating] = useState(false);
    const [prevPerspective, setPrevPerspective] = useState(perspective);

    useEffect(() => {
        if (perspective !== prevPerspective) {
            setIsAnimating(true);
            const timer = setTimeout(() => {
                setIsAnimating(false);
                setPrevPerspective(perspective);
            }, 800); // Animation duration
            return () => clearTimeout(timer);
        }
    }, [perspective, prevPerspective]);

    if (!isAnimating) return null;

    const accentColor = perspective === 'buyer' ? 'rgba(59, 130, 246, 0.4)' : 'rgba(168, 85, 247, 0.4)';

    return (
        <div className="fixed inset-0 z-[9999] pointer-events-none overflow-hidden">
            <style>{`
                @keyframes sweep {
                    0% { transform: translateX(-100%) skewX(-15deg); opacity: 0; }
                    50% { opacity: 1; }
                    100% { transform: translateX(150%) skewX(-15deg); opacity: 0; }
                }
                .sweep-overlay {
                    position: absolute;
                    top: -50%;
                    bottom: -50%;
                    width: 50%;
                    background: linear-gradient(90deg, transparent, ${accentColor}, transparent);
                    filter: blur(40px);
                    animation: sweep 0.8s cubic-bezier(0.65, 0, 0.35, 1) forwards;
                }
            `}</style>
            <div className="sweep-overlay" />
        </div>
    );
};

export default PerspectiveTransition;
