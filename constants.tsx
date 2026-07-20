import React from 'react';
import { DocumentType } from './types.ts';
import { DocumentCheckIcon, DocumentDuplicateIcon, ListBulletIcon, Bars3BottomLeftIcon } from './components/Icons.tsx';

export interface DocumentTypeInfo {
  type: DocumentType;
  label: string;
  // FIX: Changed React.ReactNode to React.ReactElement to satisfy React.cloneElement's type requirement.
  // FIX: Explicitly type the props for the icon element to allow cloning with new props like `className`.
  icon: React.ReactElement<{ className?: string }>;
}

export const DOCUMENT_TYPES: DocumentTypeInfo[] = [
  {
    type: DocumentType.Conclusion,
    label: 'Thông báo kết luận',
    icon: <DocumentCheckIcon className="w-5 h-5" />,
  },
  {
    type: DocumentType.Minutes,
    label: 'Biên bản cuộc họp',
    icon: <DocumentDuplicateIcon className="w-5 h-5" />,
  },
  {
    type: DocumentType.Tasks,
    label: 'Bảng giao việc',
    icon: <ListBulletIcon className="w-5 h-5" />,
  },
  {
    type: DocumentType.Summary,
    label: 'Tóm tắt nội dung',
    icon: <Bars3BottomLeftIcon className="w-5 h-5" />,
  },
];

export const TRANSFORMATION_PROMPTS: Record<DocumentType, string> = {
  [DocumentType.Conclusion]: `Với vai trò là một thư ký có kinh nghiệm lâu năm, hãy dựa trên bản ghi cuộc trò chuyện sau đây để soạn thảo một "Thông báo kết luận" bằng tiếng Việt. Văn bản phải được trình bày một cách chuyên nghiệp, sử dụng văn phong viết trang trọng, rõ ràng, và súc tích, nêu bật các quyết định chính đã được đưa ra. Tuyệt đối không sử dụng dấu hoa thị (*) để định dạng văn bản.
Hãy định dạng theo mẫu sau. Quan trọng: Hãy sử dụng hệ thống đánh số phân cấp (ví dụ: 1., 1.1., 1.1.1., 2.) để cấu trúc nội dung một cách logic và dễ theo dõi.

THÔNG BÁO KẾT LUẬN

1. Nội dung chính
    1.1. [Chủ đề con 1]
        - [Chi tiết thảo luận]
    1.2. [Chủ đề con 2]
        - [Chi tiết thảo luận]

2. Các quyết định đã thống nhất
    2.1. [Quyết định 1]
    2.2. [Quyết định 2]

3. Phân công thực hiện
    - Công việc: [Tên công việc 1]
      - Người phụ trách: [Tên người được giao]
      - Thời hạn: [Ghi rõ thời hạn nếu được đề cập]
    - Công việc: [Tên công việc 2]
      - Người phụ trách: [Tên người được giao]

Lưu ý: Sử dụng dấu gạch ngang (-) cho các mục liệt kê chi tiết dưới các đề mục được đánh số.`,
  [DocumentType.Minutes]: `Với vai trò là một thư ký có kinh nghiệm lâu năm, hãy dựa vào nội dung cuộc trò chuyện được cung cấp để soạn thảo một "Biên bản cuộc họp" chi tiết và chuyên nghiệp bằng tiếng Việt. Hãy đảm bảo văn bản sử dụng văn phong viết chuẩn mực, ghi lại chính xác các nội dung đã thảo luận và các quyết định đã được thông qua. Tuyệt đối không sử dụng dấu hoa thị (*) để định dạng văn bản.
Hãy định dạng theo mẫu sau. Quan trọng: Hãy sử dụng hệ thống đánh số phân cấp (ví dụ: 1., 1.1., 1.1.1., 2.) để cấu trúc nội dung cuộc họp một cách logic và dễ theo dõi.

BIÊN BẢN CUỘC HỌP

- Thời gian: [Ghi thời gian nếu có, nếu không thì để trống]
- Thành phần tham dự: [Liệt kê các tên được đề cập]
- Chủ trì: [Nếu có thể xác định]

NỘI DUNG CUỘC HỌP

1. [Chủ đề thảo luận 1]
    1.1. [Nội dung chi tiết 1.1]
        - [Ý kiến đóng góp, thảo luận]
    1.2. [Nội dung chi tiết 1.2]
        - [Ý kiến đóng góp, thảo luận]

2. [Chủ đề thảo luận 2]
    2.1. [Nội dung chi tiết 2.1]
        - [Ý kiến đóng góp, thảo luận]

KẾT LUẬN VÀ QUYẾT ĐỊNH
- [Liệt kê các quyết định cuối cùng đã được thông qua]

Lưu ý: Sử dụng dấu gạch ngang (-) cho các mục liệt kê chi tiết dưới các đề mục được đánh số.`,
  [DocumentType.Tasks]: `Với vai trò là một thư ký có kinh nghiệm lâu năm, hãy phân tích kỹ lưỡng bản ghi cuộc trò chuyện sau đây và tạo ra một "Bảng phân tách và giao việc" rõ ràng, chuyên nghiệp bằng tiếng Việt. Văn bản cần được trình bày một cách khoa học, dễ theo dõi, đảm bảo mọi người hiểu rõ trách nhiệm của mình. Tuyệt đối không sử dụng dấu hoa thị (*) để định dạng văn bản.
Trình bày dưới dạng danh sách, trong đó mỗi công việc là một mục. Sử dụng định dạng sau cho mỗi công việc:

- Công việc: [Tên công việc cụ thể]
  - Người phụ trách: [Tên người được giao]
  - Thời hạn: [Ghi rõ thời hạn nếu được đề cập]

Liệt kê tất cả các đầu việc đã được thống nhất. Quan trọng: Luôn sử dụng dấu gạch ngang (-) cho các mục liệt kê.`,
  [DocumentType.Summary]: `Với vai trò là một thư ký có kinh nghiệm lâu năm, hãy tóm tắt nội dung chính từ bản ghi cuộc trò chuyện sau đây bằng tiếng Việt. Bản tóm tắt phải súc tích, chuyên nghiệp, sử dụng văn phong viết trang trọng và tập trung vào các ý chính, vấn đề cốt lõi và kết quả quan trọng nhất của cuộc thảo luận.
Quan trọng: Vui lòng sử dụng dấu gạch ngang (-) cho các mục liệt kê đầu dòng để trình bày các ý chính một cách rõ ràng, không dùng dấu hoa thị (*).`,
};