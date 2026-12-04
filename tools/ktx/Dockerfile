# Strumenti KTX-Software (Khronos Group, Apache-2.0) per creare texture KTX2/Basis Universal.
#
# Perché in Docker: KTX-Software non è disponibile in Homebrew né su npm; installarlo sul Mac
# di ogni sviluppatore (pacchetto .pkg) sarebbe un passo manuale e non riproducibile. Qui la
# versione è fissata e il pacchetto è verificato con il suo SHA-256: chiunque, in locale o in
# CI, usa esattamente lo stesso encoder. Vedi docs/asset-pipeline.md e ADR-0008.
#
# Uso (dalla radice del repository):
#   docker build -t palazzolo3d-ktx tools/ktx
#   docker run --rm -v "$PWD":/work -w /work palazzolo3d-ktx ktx create …
#
# Per aggiornare: cambiare KTX_VERSION e i due SHA-256 (pubblicati nella pagina della release:
# https://github.com/KhronosGroup/KTX-Software/releases).

FROM debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e

ARG KTX_VERSION=4.4.2
ARG KTX_SHA256_ARM64=60382e7b842177b8048bd58ccdc770383f8ef65b94452a25d3afdb55f2405c5a
ARG KTX_SHA256_AMD64=a8781bad05f9624edbf910b7f258cd0a4ba7d3e63b49ecc0a0ab440bf6a0a245
# Impostato da Docker in base all'architettura della macchina (arm64 sul Mac, amd64 in CI).
ARG TARGETARCH

RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends ca-certificates curl bzip2; \
    case "$TARGETARCH" in \
      arm64) ktx_arch=arm64; ktx_sha256="$KTX_SHA256_ARM64" ;; \
      amd64) ktx_arch=x86_64; ktx_sha256="$KTX_SHA256_AMD64" ;; \
      *) echo "Unsupported architecture: $TARGETARCH" >&2; exit 1 ;; \
    esac; \
    archive="KTX-Software-${KTX_VERSION}-Linux-${ktx_arch}.tar.bz2"; \
    curl -fsSL -o "/tmp/$archive" \
      "https://github.com/KhronosGroup/KTX-Software/releases/download/v${KTX_VERSION}/$archive"; \
    echo "$ktx_sha256  /tmp/$archive" | sha256sum -c -; \
    mkdir /opt/ktx; \
    tar -xjf "/tmp/$archive" -C /opt/ktx --strip-components=1; \
    rm "/tmp/$archive"; \
    apt-get purge -y --auto-remove curl bzip2; \
    rm -rf /var/lib/apt/lists/*; \
    /opt/ktx/bin/ktx --version

ENV PATH="/opt/ktx/bin:${PATH}" \
    LD_LIBRARY_PATH="/opt/ktx/lib"

# Utente senza privilegi: i file creati nel volume montato non appartengono a root.
USER 1000:1000
