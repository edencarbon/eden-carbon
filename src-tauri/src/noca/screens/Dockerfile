FROM ubuntu:24.04@sha256:2cdbdced2e493da98397988c0b9d4da21e8d4e4294a9bda51ee17d2df95e246a

# The pinned Ubuntu image supplies the archive keys and signed package sources.
RUN apt-get -o Acquire::AllowInsecureRepositories=false -o APT::Update::Error-Mode=any update && \
    DEBIAN_FRONTEND=noninteractive apt-get -o APT::Get::AllowUnauthenticated=false install -y --no-install-recommends \
      xvfb openbox xterm xdotool xfonts-base fonts-dejavu-core \
      python3 python3-pil python3-tk python3-xlib && \
    apt-get clean && rm -rf /var/lib/apt/lists/* && \
    install -d -o 1000 -g 1000 -m 0700 /home/desk

COPY guest.py /opt/eden/guest.py
ENV HOME=/home/desk LANG=C.UTF-8 LC_ALL=C.UTF-8 HISTFILE=/dev/null LIBGL_ALWAYS_SOFTWARE=1
WORKDIR /home/desk
USER 1000:1000
ENTRYPOINT ["/usr/bin/python3","-I","-B","-u","/opt/eden/guest.py"]
