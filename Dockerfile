FROM node:20-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
# La app corre como "node" y necesita escribir las imágenes que se suben
RUN mkdir -p uploads/publicaciones && chown -R node:node uploads
ENV PORT=3000
EXPOSE 3000
USER node
CMD ["npm", "start"]