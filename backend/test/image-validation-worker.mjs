import { configureImageCodecs } from '../image-codecs.mjs';
import { validateImageData } from '../image-validation.js';
import jpeg from '@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm';
import webp from '@jsquash/webp/codec/dec/webp_dec.wasm';

configureImageCodecs({ jpeg, webp });

export default {
  async fetch(request) {
    try {
      const image = await validateImageData(await request.json());
      return Response.json({ mime: image.mime, width: image.width });
    } catch (error) {
      return Response.json({ error: error.message }, { status: 400 });
    }
  },
};
