FROM node:26.15.1-alpine AS build

WORKDIR /src
COPY package.json package-lock.json .npmrc tsconfig.base.json ./
COPY calm-models/ calm-models/
COPY calm-hub-extensions/compliance/ calm-hub-extensions/compliance/
RUN npm ci --workspace calm-models --workspace calm-hub-extensions/compliance --include-workspace-root=false --ignore-scripts \
    && npm run build --workspace calm-models \
    && npm run build --workspace calm-hub-extensions/compliance

FROM node:26.15.1-alpine
WORKDIR /opt/calm-hub-compliance
COPY --from=build /src/calm-hub-extensions/compliance/extension.json ./
COPY --from=build /src/calm-hub-extensions/compliance/dist/sidecar.js dist/
RUN mkdir /extensions && chown node:node /extensions
USER node
ENV HOST=0.0.0.0 PORT=8095
EXPOSE 8095
HEALTHCHECK --interval=5s --timeout=3s --retries=12 \
    CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "dist/sidecar.js"]
