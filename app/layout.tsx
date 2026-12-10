import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "云合文档 · 团队协作空间",
  description: "在线文档、多人编辑与文件管理。让团队一起书写，自动保存每一份想法。",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="antialiased">{children}</body>
    </html>
  );
}
