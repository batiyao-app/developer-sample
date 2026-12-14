FROM node:20-alpine
WORKDIR /app
COPY agent.js icon.png ./
USER node
EXPOSE 8080
CMD ["node", "agent.js"]
