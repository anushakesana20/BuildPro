FROM python:3.12-slim
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py train.py ./
# The model file is NOT baked into the image: mount it (read-only) and set MODEL_PATH.
ENV MODEL_PATH=/models/construction_cost_model.pkl
EXPOSE 8080
RUN useradd -m svc
USER svc
CMD ["gunicorn", "--bind", "0.0.0.0:8080", "--workers", "2", "--timeout", "20", "app:app"]
