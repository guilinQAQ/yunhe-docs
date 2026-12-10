import type { Metadata } from "next";
import "./login.css";
import LoginClient from "./LoginClient";

export const metadata: Metadata = {
  title: "登录 / 注册 · 云合文档",
  description: "登录或注册云合文档账号，继续编辑你的文档与文件夹。",
};

export default function LoginPage() {
  return <LoginClient />;
}
