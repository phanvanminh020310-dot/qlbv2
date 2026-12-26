FROM python:3.11.17-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 TZ=Asia/Ho_Chi_Minh HOME=/tmp
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir --only-binary=:all: -r requirements.txt
COPY main.py .
COPY models models
# Giữ bộ nhớ ổn định khi nhiều người quét cùng lúc.
ENV MALLOC_ARENA_MAX=2
USER 65534:65534
EXPOSE 8001
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s CMD ["python", "-c", "import urllib.request as u; u.urlopen('http://127.0.0.1:8001/health', timeout=4)"]
# Một tiến trình: mỗi tiến trình nạp riêng cả bộ mô hình vào bộ nhớ.
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8001", "--no-access-log"]
LABEL vn.qlbs=moi
