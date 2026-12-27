FROM node:22-slim
WORKDIR /app
COPY gemini/package*.json gemini/
RUN cd gemini && npm ci --omit=dev
COPY gemini/storage.mjs gemini/http.mjs gemini/start.mjs gemini/
COPY chatgpt/package.json chatgpt/package.json
COPY chatgpt/worker/index.js chatgpt/worker/index.js
USER node
ENV NODE_ENV=production
CMD ["node","gemini/start.mjs"]
