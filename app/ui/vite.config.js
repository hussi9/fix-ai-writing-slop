import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    license: {fileName: 'third-party-licenses.md'},
    rolldownOptions: {
      output: {postBanner: '/* Third-party licenses: /third-party-licenses.md */'},
    },
  },
});
