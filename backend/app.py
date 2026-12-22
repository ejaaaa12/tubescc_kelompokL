import os
import socket
import sqlite3
from datetime import datetime, timezone
from flask import Flask, jsonify, request, make_response

app = Flask(__name__)

DB_PATH = os.environ.get("DB_PATH", "/data/canteen.db")
CONTAINER_ID = socket.gethostname()
VALID_STATUSES = ["Diterima", "Dimasak", "Siap Diambil"]

DEFAULT_MENU = [
    ("Nasi Goreng Kantin", "Makanan", 15000, "Tersedia"),
    ("Ayam Geprek Sambal Bawang", "Makanan", 18000, "Tersedia"),
    ("Mie Tek-Tek Kuah", "Makanan", 14000, "Tersedia"),
    ("Nasi Telur Pontianak", "Makanan", 12000, "Tersedia"),
    ("Tahu Crispy Lada Garam", "Camilan", 10000, "Tersedia"),
    ("Es Teh Manis", "Minuman", 5000, "Tersedia"),
    ("Es Kopi Susu Aren", "Minuman", 12000, "Tersedia"),
    ("Air Mineral 600ml", "Minuman", 4000, "Tersedia"),
]


def get_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def init_db():
    with get_db() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS menu (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                category TEXT NOT NULL,
                price INTEGER NOT NULL,
                availability TEXT NOT NULL DEFAULT 'Tersedia'
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS orders (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                customer_name TEXT NOT NULL,
                nim TEXT NOT NULL,
                menu_id INTEGER NOT NULL,
                quantity INTEGER NOT NULL CHECK(quantity > 0),
                pickup_time TEXT NOT NULL,
                notes TEXT DEFAULT '',
                total_price INTEGER NOT NULL,
                status TEXT NOT NULL DEFAULT 'Diterima',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (menu_id) REFERENCES menu(id)
            )
            """
        )
        count = conn.execute("SELECT COUNT(*) FROM menu").fetchone()[0]
        if count == 0:
            conn.executemany(
                "INSERT INTO menu (name, category, price, availability) VALUES (?, ?, ?, ?)",
                DEFAULT_MENU,
            )
        conn.commit()


@app.after_request
def attach_container_header(response):
    response.headers["X-Handled-By"] = CONTAINER_ID
    return response


@app.route("/health", methods=["GET"])
@app.route("/api/health", methods=["GET"])
def health_check():
    return jsonify({
        "status": "ok",
        "service": "canteen-po-backend",
        "container_id": CONTAINER_ID,
    }), 200


@app.route("/menu", methods=["GET"])
@app.route("/api/menu", methods=["GET"])
def get_menu():
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM menu ORDER BY category, name").fetchall()
    return jsonify({
        "container_id": CONTAINER_ID,
        "data": [dict(row) for row in rows],
    }), 200


@app.route("/orders", methods=["GET"])
@app.route("/api/orders", methods=["GET"])
def get_orders():
    status_filter = request.args.get("status", "").strip()
    query = """
        SELECT o.*, m.name AS menu_name, m.category AS menu_category, m.price AS unit_price
        FROM orders o
        JOIN menu m ON o.menu_id = m.id
    """
    params = []
    if status_filter and status_filter in VALID_STATUSES:
        query += " WHERE o.status = ?"
        params.append(status_filter)
    query += " ORDER BY o.id DESC"

    with get_db() as conn:
        rows = conn.execute(query, params).fetchall()

    return jsonify({
        "container_id": CONTAINER_ID,
        "data": [dict(row) for row in rows],
    }), 200


@app.route("/orders", methods=["POST"])
@app.route("/api/orders", methods=["POST"])
def create_order():
    payload = request.get_json(silent=True) or {}

    customer_name = str(payload.get("customer_name", "")).strip()
    nim = str(payload.get("nim", "")).strip()
    pickup_time = str(payload.get("pickup_time", "")).strip()
    notes = str(payload.get("notes", "")).strip()

    try:
        menu_id = int(payload.get("menu_id", 0))
        quantity = int(payload.get("quantity", 0))
    except (TypeError, ValueError):
        return jsonify({"error": "menu_id dan quantity harus berupa angka bulat."}), 400

    if not customer_name or not nim or not pickup_time:
        return jsonify({"error": "Nama pemesan, NIM, dan jam ambil wajib diisi."}), 400
    if quantity < 1 or quantity > 20:
        return jsonify({"error": "Jumlah porsi harus antara 1 sampai 20."}), 400

    now = datetime.now(timezone.utc).isoformat()

    with get_db() as conn:
        menu_item = conn.execute("SELECT * FROM menu WHERE id = ?", (menu_id,)).fetchone()
        if not menu_item:
            return jsonify({"error": "Menu tidak ditemukan."}), 404

        total_price = menu_item["price"] * quantity
        cursor = conn.execute(
            """
            INSERT INTO orders (
                customer_name, nim, menu_id, quantity, pickup_time,
                notes, total_price, status, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, 'Diterima', ?, ?)
            """,
            (customer_name, nim, menu_id, quantity, pickup_time, notes, total_price, now, now),
        )
        conn.commit()
        new_id = cursor.lastrowid
        order_row = conn.execute(
            """
            SELECT o.*, m.name AS menu_name, m.category AS menu_category, m.price AS unit_price
            FROM orders o
            JOIN menu m ON o.menu_id = m.id
            WHERE o.id = ?
            """,
            (new_id,),
        ).fetchone()

    return jsonify({
        "message": "Pre-order berhasil dibuat.",
        "container_id": CONTAINER_ID,
        "data": dict(order_row),
    }), 201


@app.route("/orders/<int:order_id>/status", methods=["PUT", "PATCH"])
@app.route("/api/orders/<int:order_id>/status", methods=["PUT", "PATCH"])
def update_order_status(order_id):
    payload = request.get_json(silent=True) or {}
    new_status = str(payload.get("status", "")).strip()

    if new_status not in VALID_STATUSES:
        return jsonify({
            "error": f"Status tidak valid. Pilih salah satu: {', '.join(VALID_STATUSES)}."
        }), 400

    now = datetime.now(timezone.utc).isoformat()

    with get_db() as conn:
        existing = conn.execute("SELECT id FROM orders WHERE id = ?", (order_id,)).fetchone()
        if not existing:
            return jsonify({"error": "Pesanan tidak ditemukan."}), 404

        conn.execute(
            "UPDATE orders SET status = ?, updated_at = ? WHERE id = ?",
            (new_status, now, order_id),
        )
        conn.commit()
        updated = conn.execute(
            """
            SELECT o.*, m.name AS menu_name, m.category AS menu_category, m.price AS unit_price
            FROM orders o
            JOIN menu m ON o.menu_id = m.id
            WHERE o.id = ?
            """,
            (order_id,),
        ).fetchone()

    return jsonify({
        "message": "Status pesanan diperbarui.",
        "container_id": CONTAINER_ID,
        "data": dict(updated),
    }), 200


@app.route("/orders/<int:order_id>", methods=["DELETE"])
@app.route("/api/orders/<int:order_id>", methods=["DELETE"])
def delete_order(order_id):
    with get_db() as conn:
        existing = conn.execute("SELECT id FROM orders WHERE id = ?", (order_id,)).fetchone()
        if not existing:
            return jsonify({"error": "Pesanan tidak ditemukan."}), 404

        conn.execute("DELETE FROM orders WHERE id = ?", (order_id,))
        conn.commit()

    return jsonify({
        "message": f"Pesanan #{order_id} berhasil dihapus.",
        "container_id": CONTAINER_ID,
    }), 200


init_db()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000)