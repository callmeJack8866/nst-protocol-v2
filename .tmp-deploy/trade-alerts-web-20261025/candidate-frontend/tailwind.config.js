/** @type {import('tailwindcss').Config} */
export default {
    content: [
        "./index.html",
        "./src/**/*.{js,ts,jsx,tsx}",
    ],
    theme: {
        extend: {
            colors: {
                primary: {
                    50: '#ecfdf5',
                    100: '#d1fae5',
                    200: '#a7f3d0',
                    300: '#6ee7b7',
                    400: '#34d399',
                    500: '#10b981', // Emerald equivalent
                    600: '#059669',
                    700: '#047857',
                    800: '#065f46',
                    900: '#064e3b',
                },
                dark: {
                    50: '#f6f6f9',
                    100: '#ececf2',
                    200: '#d5d6e2',
                    300: '#b1b3c8',
                    400: '#8789a9',
                    500: '#686a8f',
                    600: '#535576',
                    700: '#444560',
                    800: '#3b3b51',
                    900: '#1a1a2e',
                    950: '#0f0f1a',
                },
            },
            fontFamily: {
                sans: ['Inter', 'system-ui', 'sans-serif'],
            },
        },
    },
    plugins: [],
}
