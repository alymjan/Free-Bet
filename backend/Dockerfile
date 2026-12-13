FROM node:20.18-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY src/ ./src/

# Run as the unprivileged "node" user that ships with the image
USER node

EXPOSE 3000
# Run node directly (not via npm) so it receives SIGTERM from Kubernetes
CMD ["node", "src/server.js"]
