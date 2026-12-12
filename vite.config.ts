import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // Względne ścieżki działają na GitHub Pages pod dowolnym adresem;
  // w razie potrzeby możesz zmienić na '/nazwa-repo/' (np. '/adsc-hub/').
  base: './',
  plugins: [react(), tailwindcss()],
})
