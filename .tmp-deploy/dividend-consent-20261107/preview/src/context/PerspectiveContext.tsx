import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';

type Perspective = 'buyer' | 'seller';

interface PerspectiveContextType {
    perspective: Perspective;
    setPerspective: (p: Perspective) => void;
}

const PerspectiveContext = createContext<PerspectiveContextType | undefined>(undefined);

const PERSPECTIVE_STORAGE_KEY = 'nst-perspective';

export const PerspectiveProvider = ({ children }: { children: ReactNode }) => {
    // Initialize from localStorage or default to 'buyer'
    const [perspective, setPerspectiveState] = useState<Perspective>(() => {
        const stored = localStorage.getItem(PERSPECTIVE_STORAGE_KEY);
        return (stored === 'buyer' || stored === 'seller') ? stored : 'buyer';
    });

    // Wrapper to persist to localStorage
    const setPerspective = (p: Perspective) => {
        setPerspectiveState(p);
        localStorage.setItem(PERSPECTIVE_STORAGE_KEY, p);
    };

    // Global theme synchronization - updates body class for CSS variables
    useEffect(() => {
        document.body.classList.remove('mode-buyer', 'mode-seller');
        document.body.classList.add(`mode-${perspective}`);
        // No cleanup - we want the class to persist across component unmounts
    }, [perspective]);

    return (
        <PerspectiveContext.Provider value={{ perspective, setPerspective }}>
            {children}
        </PerspectiveContext.Provider>
    );
};

export const usePerspective = () => {
    const context = useContext(PerspectiveContext);
    if (context === undefined) {
        throw new Error('usePerspective must be used within a PerspectiveProvider');
    }
    return context;
};
