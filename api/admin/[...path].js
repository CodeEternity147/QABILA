const handler = require("../../server");

module.exports = (request, response) => {
  const path = Array.isArray(request.query?.path)
    ? request.query.path.join("/")
    : String(request.query?.path || "");
  request.url = `/api/admin/${path}`;
  return handler(request, response);
};
