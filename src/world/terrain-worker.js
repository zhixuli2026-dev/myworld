import { Chunk } from './chunk.js';
import { FrontierGen } from './frontier.js';

let generator;
self.onmessage = ({ data: { seed, version, cx, cz } }) => {
  if (!generator || generator.seed !== seed || generator.version !== version) generator = new FrontierGen(seed, version);
  const chunk = generator.generateChunk(new Chunk(cx, cz));
  self.postMessage({ cx, cz, blocks: chunk.data, landmark: chunk.landmark }, [chunk.data.buffer]);
};
