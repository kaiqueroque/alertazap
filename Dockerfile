FROM node:20-slim
WORKDIR /app
# Dependências do Chromium/Puppeteer
RUN apt-get update && apt-get install -y chromium && rm -rf /var/lib/apt/lists/*
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate
# Build do Next.js: o CMD usa `next start`, que exige o build de produção
# (a pasta .next/ é ignorada pelo git e não vem no repositório).
RUN npm run build
EXPOSE 3000 3001
CMD ["npm", "run", "start"]
