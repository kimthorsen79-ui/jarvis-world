FROM python:3.13-alpine
COPY reader.py /reader.py
EXPOSE 8790
# Kører som root, fordi Home Assistant kun lader root læse appens indstillinger. Der er ingen andre rettigheder i config.yaml.
CMD ["python3", "-I", "/reader.py"]
