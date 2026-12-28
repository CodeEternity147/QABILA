const handler = require("../server");

module.exports = (request, response) => {
  request.url = "/api/storefront";
  return handler(request, response);
};
