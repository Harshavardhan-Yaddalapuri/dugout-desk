FROM python:3.12-slim AS chadwick
RUN apt-get update \
  && apt-get install -y --no-install-recommends build-essential autoconf automake libtool pkg-config ca-certificates git \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /src
ARG CHADWICK_TAG=v0.11.0
RUN git clone --depth 1 --branch "${CHADWICK_TAG}" https://github.com/chadwickbureau/chadwick.git . \
  && test "$(git rev-parse HEAD)" = "a78d07691f674f6b09e5f327eb6c9231b35b9872" \
  && autoreconf -fi \
  && ./configure \
  && make -j"$(nproc)" \
  && make install

FROM python:3.12-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates git \
  && rm -rf /var/lib/apt/lists/*
COPY --from=chadwick /usr/local/bin/cwevent /usr/local/bin/cwgame /usr/local/bin/
COPY --from=chadwick /usr/local/lib/libchadwick.so* /usr/local/lib/
RUN ldconfig
WORKDIR /app
COPY pipeline /app/pipeline
COPY db /app/db
RUN pip install --no-cache-dir /app/pipeline
ENV LD_LIBRARY_PATH=/usr/local/lib
CMD ["dugout-ingest", "load", "--database-url", "postgresql://dugout:dugout@postgres:5432/dugout", "--fixture", "/fixtures"]
