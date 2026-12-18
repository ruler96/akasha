ARG BASE_IMAGE
FROM ${BASE_IMAGE}
ARG PREPARE_COMMAND=""
ARG TOOLS_COMMAND=""
RUN if [ -n "${PREPARE_COMMAND}" ]; then sh -c "${PREPARE_COMMAND}"; fi
RUN if [ -n "${TOOLS_COMMAND}" ]; then sh -c "${TOOLS_COMMAND}"; fi
COPY akasha /opt/akasha
COPY matrix /opt/akasha-matrix
RUN chmod 755 /opt/akasha/dist/akasha.js && ln -s /opt/akasha/dist/akasha.js /usr/local/bin/akasha
