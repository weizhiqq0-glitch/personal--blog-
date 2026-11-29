import {fileURLToPath} from 'node:url';
import {defineConfig} from '../frontend/node_modules/vite/dist/node/index.js';
import react from '../frontend/node_modules/@vitejs/plugin-react/dist/index.js';
export default defineConfig({root:fileURLToPath(new URL('.',import.meta.url)),plugins:[react()],base:'./',resolve:{alias:{react:fileURLToPath(new URL('../frontend/node_modules/react',import.meta.url)),'react-dom':fileURLToPath(new URL('../frontend/node_modules/react-dom',import.meta.url))}},build:{manifest:true,outDir:'dist',emptyOutDir:false}});
