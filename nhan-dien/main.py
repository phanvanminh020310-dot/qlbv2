"""Dịch vụ nhận diện khuôn mặt, chạy cạnh phần mềm trong mạng nội bộ của Docker.

Chỉ tính toán: nhận một ảnh, trả về có phải người thật không và đặc trưng khuôn mặt. Không lưu ảnh, không ghi ảnh vào nhật ký.
Hai tệp trong models/ và bốn mô hình .onnx giữ nguyên như bản cũ: đổi một chút là khuôn mặt đã chụp không còn khớp.
"""
import base64
import os
import secrets
import sys
import threading
from contextlib import asynccontextmanager

os.environ.setdefault("OPENCV_IO_MAX_IMAGE_PIXELS", "40000000")  # chặn ảnh nhỏ giải nén ra khổng lồ

import cv2
import numpy as np
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from models.anti_spoof import anti_spoof_engine
from models.face_encoder import face_encoder

KHOA = os.getenv("NHAN_DIEN_KHOA", "").strip()
if len(KHOA) < 32:
    sys.exit("Thiếu NHAN_DIEN_KHOA (ít nhất 32 ký tự). trien-khai/cai-dat.sh tự tạo khoá này.")


@asynccontextmanager
async def lam_nong(_: FastAPI):
    """Chạy thử một lượt để lần quét đầu tiên trong ngày không bị chậm. Mô hình hỏng thì dừng ngay lúc bật."""
    anh = np.zeros((320, 320, 3), dtype=np.uint8)
    for m in (face_encoder, anti_spoof_engine):
        m.detector.setInputSize((320, 320))
        m.detector.detect(anh)
    face_encoder.arcface_session.run(None, {face_encoder.arcface_input_name: np.zeros((1, 3, 112, 112), np.float32)})
    o = np.zeros((1, 3, 80, 80), np.float32)
    anti_spoof_engine.session_s27.run(None, {anti_spoof_engine.input_name_s27: o})
    anti_spoof_engine.session_s40.run(None, {anti_spoof_engine.input_name_s40: o})
    print("Nhận diện khuôn mặt: sẵn sàng, OpenCV", cv2.__version__, flush=True)
    yield


app = FastAPI(title="Nhận diện khuôn mặt", lifespan=lam_nong, docs_url=None, redoc_url=None, openapi_url=None)


def dung_khoa(x_ai_service_key: str = Header(default="")) -> None:
    if not secrets.compare_digest(x_ai_service_key.encode(), KHOA.encode()):
        raise HTTPException(401, "Sai khoá dịch vụ")


class Anh(BaseModel):
    image_base64: str = Field(min_length=100, max_length=8_000_000)


CANH, THU = 1280, 960  # ảnh lớn hơn CANH làm bộ dò bắt nhầm chỗ không phải mặt, nên đưa về THU
mot_luot = threading.Lock()  # máy ít nhân: làm lần lượt nhanh hơn làm chen nhau và giữ bộ nhớ ổn định


def vua(anh: str) -> str:
    """Thu nhỏ ảnh quá lớn. Ảnh vừa cỡ giữ nguyên từng điểm ảnh; ảnh hỏng để bước sau báo lỗi."""
    try:
        a = cv2.imdecode(np.frombuffer(base64.b64decode(anh.split(",")[-1]), np.uint8), cv2.IMREAD_COLOR)
    except (ValueError, cv2.error):
        return anh
    if a is None or max(a.shape[:2]) <= CANH:
        return anh
    k = THU / max(a.shape[:2])
    a = cv2.resize(a, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    return base64.b64encode(cv2.imencode(".jpg", a, [cv2.IMWRITE_JPEG_QUALITY, 95])[1]).decode()


@app.get("/health")
def health() -> dict:
    return {"ok": True}


@app.post("/api/ai/verify-and-extract", dependencies=[Depends(dung_khoa)])
def kiem_tra(a: Anh) -> dict:
    """Người thật hay ảnh giả, rồi mới lấy đặc trưng khuôn mặt."""
    with mot_luot:
        anh = vua(a.image_base64)
        that = anti_spoof_engine.analyze_image_base64(anh)
        if not that["is_live"]:
            return {"success": False, "is_live": False, "reason": that["reason"], "spoof_type": that["spoof_type"], "liveness_score": that["score"]}
        mat = face_encoder.extract_embedding_from_base64(anh)
    return {"success": mat["success"], "is_live": True, "reason": mat.get("error"), "liveness_score": that["score"], "embedding": mat["embedding"]}


@app.post("/api/ai/extract-embedding", dependencies=[Depends(dung_khoa)])
def dac_trung(a: Anh) -> dict:
    """Đặc trưng khuôn mặt của ảnh dùng làm mẫu."""
    with mot_luot:
        mat = face_encoder.extract_embedding_from_base64(vua(a.image_base64))
    if not mat["success"]:
        raise HTTPException(400, mat["error"])
    return {"success": True, "embedding": mat["embedding"], "quality_score": mat["quality_score"]}
