-- Chỉ đổi tên văn bản làm căn cứ, mức tiền giữ nguyên: Thông tư 224/2026/TT-BQP áp dụng đúng mức của Nghị định 192/2026/NĐ-CP cho Quân đội.
UPDATE "pttt_rules" SET "basis" = replace("basis", 'Nghị định 192/2026/NĐ-CP, Điều 4', 'Thông tư 224/2026/TT-BQP') WHERE "basis" LIKE '%Nghị định 192/2026/NĐ-CP, Điều 4%';
