FROM node:22-alpine

# Set working directory
WORKDIR /app

# Copy all files
COPY . .

# Build frontend
WORKDIR /app/client
RUN npm install
RUN npm run build

# Install backend dependencies
WORKDIR /app/server
RUN npm install

# Set environment variables for production
ENV NODE_ENV=production
ENV PORT=8762
# We map the data directory to a volume to persist SQLite
ENV DATABASE_DIR=/data

# Expose port
EXPOSE 8762

# Run the application
CMD ["node", "index.js"]
