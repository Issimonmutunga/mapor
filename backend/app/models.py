from pydantic import BaseModel, Field, field_validator

HEX = r"^#[0-9a-fA-F]{6}$"


def _clean(v: str) -> str:
    return " ".join(v.split())


class ProjectIn(BaseModel):
    project_name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=500)
    geographic_level: str = Field(default="ward", pattern="^(ward)$")

    _c = field_validator("project_name")(_clean)


class ProjectPatch(BaseModel):
    project_name: str | None = Field(default=None, min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=500)


class ClassIn(BaseModel):
    class_name: str = Field(min_length=1, max_length=60)
    colour_hex: str = Field(pattern=HEX)
    description: str = Field(default="", max_length=300)

    _c = field_validator("class_name")(_clean)


class ClassPatch(BaseModel):
    class_name: str | None = Field(default=None, min_length=1, max_length=60)
    colour_hex: str | None = Field(default=None, pattern=HEX)
    description: str | None = Field(default=None, max_length=300)


class AssignmentOp(BaseModel):
    operation_id: str = Field(min_length=8, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    unit_ids: list[str] = Field(min_length=1, max_length=500)
    class_id: str | None = None
    expected: dict[str, str] | None = None


class AssignmentBatch(BaseModel):
    operations: list[AssignmentOp] = Field(min_length=1, max_length=100)


class GoogleLogin(BaseModel):
    credential: str = Field(min_length=10, max_length=4096)


class GoogleCode(BaseModel):
    code: str = Field(min_length=10, max_length=2048)


class DevLogin(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=120)


REF = r"^[A-Za-z0-9_-]{8,64}$"


class TestTopUp(BaseModel):
    pack_id: str = Field(min_length=1, max_length=32)
    reference: str = Field(pattern=REF)


class MapExport(BaseModel):
    constituency_id: str = Field(min_length=1, max_length=64, pattern=r"^[a-z0-9-]+$")
    export_id: str = Field(pattern=REF)
    title: str = Field(default="", max_length=60)
    subtitle: str = Field(default="", max_length=80)
    style: str = Field(default="light", pattern="^(light|dark)$")
    labels: str = Field(default="names", pattern="^(names|codes)$")

    _c = field_validator("title", "subtitle")(_clean)


class PaystackStart(BaseModel):
    pack_id: str = Field(min_length=1, max_length=32)


class PaystackVerify(BaseModel):
    reference: str = Field(pattern=r"^mapor_[a-f0-9]{20}$")
