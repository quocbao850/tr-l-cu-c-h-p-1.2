
export type AuthState = 'UNAUTHENTICATED' | 'AUTHENTICATING' | 'AUTHORIZED' | 'UNAUTHORIZED';

export interface User {
  name: string;
  email: string;
}

// --- --- --- --- --- --- --- --- --- --- --- --- --- --- ---
// PHẦN QUAN TRỌNG DÀNH CHO NHÀ PHÁT TRIỂN
// --- --- --- --- --- --- --- --- --- --- --- --- --- --- ---
// TRONG MÔI TRƯỜNG THỰC TẾ:
// 1. Danh sách `allowedEmails` này PHẢI được lưu trữ và quản lý trên một máy chủ backend an toàn, không được để ở phía client.
// 2. Hàm `signInWithGoogle` sẽ gọi đến API đăng nhập của Google (OAuth 2.0), sau đó gửi token nhận được về backend để xác thực.
// 3. Backend sẽ xác minh token, lấy email người dùng, và kiểm tra với danh sách trong cơ sở dữ liệu để quyết định có cấp quyền hay không.
//
// Hiện tại, chúng ta đang giả lập (mock) toàn bộ quá trình này.
// --- --- --- --- --- --- --- --- --- --- --- --- --- --- ---

const allowedEmails: string[] = [
  'testuser@gmail.com',
  'admin@example.com',
  'another.user@domain.org',
  'friend@example.com' // Thêm email của bạn bè vào đây
];

// Giả lập một người dùng đang đăng nhập
const mockCurrentUser: User = {
    name: 'Friend User',
    email: 'friend@example.com' // Đặt email của bạn bè làm mặc định để họ có thể dùng ngay
}

/**
 * Giả lập quá trình đăng nhập với Google và kiểm tra quyền truy cập.
 * @returns A Promise that resolves with the User object if authorized, or null if not.
 */
export const signInWithGoogle = (): Promise<User | null> => {
  return new Promise((resolve, reject) => {
    // Giả lập độ trễ mạng
    setTimeout(() => {
      console.log(`Simulating login for: ${mockCurrentUser.email}`);
      if (allowedEmails.includes(mockCurrentUser.email)) {
        console.log('Access GRANTED.');
        resolve(mockCurrentUser);
      } else {
        console.log('Access DENIED.');
        resolve(null);
      }
    }, 1500); // 1.5 giây độ trễ
  });
};

/**
 * Giả lập quá trình đăng xuất.
 * @returns A Promise that resolves when sign out is complete.
 */
export const signOut = (): Promise<void> => {
    return new Promise((resolve) => {
        setTimeout(() => {
            console.log('User signed out.');
            resolve();
        }, 500);
    });
};
