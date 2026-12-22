import http from "k6/http";
import { check, sleep } from "k6";

const BASE_URL = __ENV.BASE_URL || "http://localhost:8080";

export const options = {
  stages: [
    { duration: "15s", target: 20 },  // ramp-up ke 20 VU
    { duration: "30s", target: 50 },  // peak load 50 VU
    { duration: "15s", target: 0 },   // ramp-down
  ],
  thresholds: {
    http_req_duration: ["p(95)<300"], // target p(95) < 300ms
    http_req_failed: ["rate<0.01"],   // error rate < 1%
  },
};

export default function () {
  const resHealth = http.get(`${BASE_URL}/health`);
  check(resHealth, {
    "health 200": (r) => r.status === 200,
    "has X-Handled-By": (r) => Boolean(r.headers["X-Handled-By"]),
  });

  const resMenu = http.get(`${BASE_URL}/menu`);
  check(resMenu, {
    "menu 200": (r) => r.status === 200,
  });

  const resOrders = http.get(`${BASE_URL}/orders`);
  check(resOrders, {
    "orders 200": (r) => r.status === 200,
  });

  sleep(0.3);
}
