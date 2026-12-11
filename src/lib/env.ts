/**
 * Đọc cấu hình lúc chạy từ process.env (không dùng import.meta.env vì Vite sẽ "đóng băng"
 * giá trị vào bản build — khóa API phải đổi được mà không cần build lại).
 */
import fs from 'node:fs';
import path from 'node:path';

let loaded = false;

function loadDotEnv() {
  if (loaded) return;
  loaded = true;
  const file = path.resolve(process.cwd(), '.env');
  if (fs.existsSync(file) && typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile(file); // không ghi đè biến đã có trong môi trường
    } catch {
      /* .env lỗi cú pháp: bỏ qua, dùng biến môi trường hệ thống */
    }
  }
}

export function env(name: string, fallback = ''): string {
  loadDotEnv();
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v;
}

export function envInt(name: string, fallback: number): number {
  const n = Number.parseInt(env(name), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export const siteUrl = () => env('SITE_URL', 'https://toikhoe.net').replace(/\/+$/, '');
export const contentDir = () => path.resolve(process.cwd(), env('CONTENT_DIR', './src/content'));
export const dataDir = () => path.resolve(process.cwd(), env('DATA_DIR', './data'));
