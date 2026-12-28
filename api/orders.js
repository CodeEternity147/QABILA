const handler = require("../server");

module.exports = (request, response) => {
  request.url = "/api/orders";
  return handler(request, response);
};
