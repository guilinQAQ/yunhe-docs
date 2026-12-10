import type { Metadata } from "next";
import "../login/login.css";
import "./account.css";
import AccountClient from "./AccountClient";

export const metadata: Metadata = {
  title: "账号设置 · 云合文档",
  description: "查看云合账号信息，修改密码并让其他设备退出登录。",
};

export default function AccountPage() {
  return <AccountClient />;
}
