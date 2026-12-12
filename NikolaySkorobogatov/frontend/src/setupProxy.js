// Страницы /tasks и /admin/tasks не должны конфликтовать с REST API.
// CRA подключает этот файл только в режиме разработки (npm start).
const { createProxyMiddleware } = require('http-proxy-middleware');

module.exports = function (app) {
  app.use(createProxyMiddleware('/api', {
    target: process.env.API_UPSTREAM || 'http://127.0.0.1:8080',
    changeOrigin: false,
    pathRewrite: { '^/api': '' },
  }));
};
